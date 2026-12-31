// 記録のメモから寺社の情報（駐車場・受付時間など）を取り出し、寺社ごとにまとめる（Issue #46）
// 呼び出した人と回数の判定は extract.ts（Deno テストあり）。ここは Supabase・Claude・時計をつなぐ。
//
// ⚠ config.toml で verify_jwt = false（他の関数と同じゲートウェイの都合）。
//   本人確認は getUser() が唯一の防衛線。user_id をリクエストボディから読まないこと。
//   メモは本人の文章なので、ログに出さない
//
// 必要な secrets: ANTHROPIC_API_KEY（research-spot / crawl-spot-sources と共用）
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { handleExtractRequest } from './extract.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface ExtractedInfo {
  parking?: { available: boolean; capacity?: number; location?: string };
  affiliated_shrines?: { name: string; details?: string }[];
  reception_hours?: { open?: string; close?: string; notes?: string };
  access_notes?: { type: string; text: string }[];
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function extractBearerToken(header: string | null): string | null {
  const token = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  return token ? token : null;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const authClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!);
    const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const body = await req.json().catch(() => ({}));
    const result = await handleExtractRequest(
      {
        getUserId: async token => {
          const { data, error } = await authClient.auth.getUser(token);
          return error || !data?.user ? null : data.user.id;
        },
        getOwnStamp: async (stampId, userId) => {
          const { data, error } = await admin
            .from('stamps')
            .select('memo, spot_id')
            .eq('id', stampId)
            .eq('user_id', userId)
            .maybeSingle();
          if (error) throw new Error(error.message);
          return data;
        },
        claimRequest: async (userId, sinceIso, limit) => {
          const { data, error } = await admin.rpc('claim_spot_info_extraction', {
            p_user: userId,
            p_since: sinceIso,
            p_limit: limit,
          });
          if (error) throw new Error(error.message);
          return data === true;
        },
        extract: memo => callClaudeApi(Deno.env.get('ANTHROPIC_API_KEY')!, memo),
        saveExtracted: async (stampId, extracted) => {
          const { error } = await admin
            .from('stamps')
            .update({ extracted_info: extracted })
            .eq('id', stampId);
          if (error) console.error('[extract] stamp update:', error.message);
        },
        aggregate: spotId => aggregateSpotInfo(admin, spotId),
        now: () => Date.now(),
      },
      extractBearerToken(req.headers.get('Authorization')),
      body && typeof body === 'object' && !Array.isArray(body) ? body : {}
    );
    return json(result.body, result.status);
  } catch (error) {
    console.error('[extract] unexpected:', error);
    return json({ error: 'internal error' }, 500);
  }
});

async function callClaudeApi(apiKey: string, memo: string): Promise<ExtractedInfo | null> {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: memo,
        },
      ],
      system: `あなたは御朱印・神社仏閣の口コミから構造化情報を抽出するアシスタントです。
ユーザーの投稿コメントから以下の情報を抽出してJSON形式で返してください。
該当する情報がない場合は、そのフィールドを省略してください。
推測や創作は行わず、コメントに明示的に書かれている情報のみ抽出してください。

抽出対象:
1. parking: 駐車場情報 (available: boolean, capacity?: number, location?: string)
2. affiliated_shrines: 兼務社情報 (name: string, details?: string)[]
3. reception_hours: 受付時間 (open?: string HH:MM, close?: string HH:MM, notes?: string)
4. access_notes: アクセス情報の配列 ({ type: "walking" | "car" | "bus" | "train" | "note", text: string })[]
   - type は情報の種類: walking=徒歩, car=車, bus=バス, train=電車, note=その他
   - 1つのコメントから複数のアクセス情報を抽出可能

JSONのみを返してください。説明文は不要です。該当情報がない場合は空のオブジェクト {} を返してください。`,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Claude API error:', response.status, errorText);
    throw new Error(`Claude API ${response.status}`);
  }

  const result = await response.json();
  const text = result.content?.[0]?.text ?? '{}';

  try {
    // Extract JSON from potential markdown code blocks
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, text];
    return JSON.parse(jsonMatch[1].trim());
  } catch {
    console.error('[extract] failed to parse Claude response');
    return {};
  }
}

async function aggregateSpotInfo(supabase: SupabaseClient, spotId: string): Promise<void> {
  // Get all stamps with extracted_info for this spot
  const { data: stamps, error } = await supabase
    .from('stamps')
    .select('id, extracted_info, visited_at')
    .eq('spot_id', spotId)
    .not('extracted_info', 'is', null)
    .order('visited_at', { ascending: false });

  if (error || !stamps || stamps.length === 0) return;

  const infoTypes = ['parking', 'affiliated_shrines', 'reception_hours', 'access_notes'] as const;

  for (const infoType of infoTypes) {
    const relevantStamps = stamps.filter(
      (s: { extracted_info: Record<string, unknown> }) => s.extracted_info?.[infoType] != null
    );

    if (relevantStamps.length === 0) continue;

    let aggregatedData: unknown;
    const sourceStampIds = relevantStamps.map((s: { id: string }) => s.id);
    const latestDate = relevantStamps[0].visited_at;

    switch (infoType) {
      case 'parking': {
        // Majority vote from latest 3
        const recent = relevantStamps.slice(0, 3);
        const availableCount = recent.filter(
          (s: { extracted_info: Record<string, { available: boolean }> }) =>
            s.extracted_info.parking?.available === true
        ).length;
        const latestParking = relevantStamps[0].extracted_info.parking;
        aggregatedData = {
          ...latestParking,
          available: availableCount > recent.length / 2,
        };
        break;
      }
      case 'affiliated_shrines': {
        // Union by name
        const allShrines: { name: string; details?: string }[] = [];
        const seenNames = new Set<string>();
        for (const s of relevantStamps) {
          for (const shrine of s.extracted_info.affiliated_shrines ?? []) {
            if (!seenNames.has(shrine.name)) {
              seenNames.add(shrine.name);
              allShrines.push(shrine);
            }
          }
        }
        aggregatedData = allShrines;
        break;
      }
      case 'reception_hours': {
        // Latest wins
        aggregatedData = relevantStamps[0].extracted_info[infoType];
        break;
      }
      case 'access_notes': {
        // Union by text (deduplicate)
        const allNotes: { type: string; text: string }[] = [];
        const seenTexts = new Set<string>();
        for (const s of relevantStamps) {
          const notes = s.extracted_info.access_notes ?? [];
          for (const note of notes) {
            if (!seenTexts.has(note.text)) {
              seenTexts.add(note.text);
              allNotes.push(note);
            }
          }
        }
        aggregatedData = allNotes;
        break;
      }
    }

    // Calculate confidence score
    const baseScore = relevantStamps.length >= 3 ? 0.8 : relevantStamps.length >= 2 ? 0.6 : 0.3;
    const latestTimestamp = new Date(latestDate);
    const daysSinceLatest = (Date.now() - latestTimestamp.getTime()) / (1000 * 60 * 60 * 24);
    const recencyBonus = daysSinceLatest <= 30 ? 0.2 : 0;
    const confidenceScore = Math.min(1.0, baseScore + recencyBonus);

    // UPSERT
    await supabase.from('spot_aggregated_info').upsert(
      {
        spot_id: spotId,
        info_type: infoType,
        info_data: typeof aggregatedData === 'string' ? { value: aggregatedData } : aggregatedData,
        source_stamp_ids: sourceStampIds,
        confidence_score: confidenceScore,
        last_reported_at: latestDate,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'spot_id,info_type' }
    );
  }
}
