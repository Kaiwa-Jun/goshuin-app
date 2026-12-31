import { File } from 'expo-file-system';

import { supabase } from '@services/supabase';
import { describeSupabaseError } from '@/utils/supabaseError';
import {
  stampOriginalUrl,
  stampTransformUrl,
  stampVariantPath,
  THUMB_DIR,
  VIEW_DIR,
} from '@/utils/stampThumb';
import { toUploadableJpeg } from '@/utils/toUploadableJpeg';
import type { Stamp, StampWithSpot, PublicStampWithUser } from '@/types/supabase';

/**
 * sign-stamp-upload の署名に含まれている形式（supabase/functions/sign-stamp-upload の
 * CONTENT_TYPE）。違う形式で送ると R2 が 403 を返す
 */
const STAMP_IMAGE_CONTENT_TYPE = 'image/jpeg';

export async function fetchVisitedSpotIds(): Promise<Set<string>> {
  const { data, error } = await supabase.from('stamps').select('spot_id');

  // 空 Set を返すと呼び出し元が「まだ0件」と区別できない。
  // 記録完了画面はこの件数でバッジを判定するため、握り潰すと嘘の数字を祝うことになる（Issue #133）
  if (error) {
    throw new Error(describeSupabaseError(error, '訪問済みスポットの取得に失敗しました'));
  }

  return new Set((data as { spot_id: string }[]).map(row => row.spot_id));
}

export async function fetchStampsBySpotId(spotId: string): Promise<Stamp[]> {
  const { data, error } = await supabase
    .from('stamps')
    .select('*')
    .eq('spot_id', spotId)
    .order('visited_at', { ascending: false })
    // 同じ日に同じ場所で複数枚いただくのは普通のこと（大崎八幡宮など）。
    // visited_at だけだと同日分の順序は Postgres 任せになり、開くたびに並びが変わる
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('fetchStampsBySpotId error:', error.message);
    return [];
  }

  return data as Stamp[];
}

/** 電波の一時の途切れで記録を落とさないよう、1回だけやり直す */
async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    return run();
  }
}

/** R2 に置くためのキーと署名付き URL（Issue #227 S3）。キーは関数が決める */
async function signR2Upload(userId: string, size: number): Promise<{ path: string; url: string }> {
  const { data, error } = await supabase.functions.invoke('sign-stamp-upload', {
    body: { action: 'upload', size },
  });
  if (error) throw error;
  // キーは関数が本人のフォルダの下に決めるが、念のため食い違ったら使わない
  if (typeof data?.path !== 'string' || !data.path.startsWith(`${userId}/`)) {
    throw new Error('保存先を受け取れませんでした');
  }
  return { path: data.path, url: data.url };
}

async function putToR2(url: string, bytes: Uint8Array): Promise<void> {
  // Content-Type と大きさは署名に含まれている。違うと R2 が 403 を返す
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': STAMP_IMAGE_CONTENT_TYPE },
    // RN の fetch の型には Uint8Array が無いが、実行時は通る（Issue #118。
    // FormData を渡すと実機で落ちる。stamps-upload-native.test.ts で再現している）
    body: bytes as unknown as BodyInit,
  });
  if (!res.ok) throw new Error(`status=${res.status}`);
}

async function deleteFromR2(paths: string[]): Promise<void> {
  const { error } = await supabase.functions.invoke('sign-stamp-upload', {
    body: { action: 'delete', paths },
  });
  if (error) throw new Error(describeSupabaseError(error, '画像の削除に失敗しました'));
}

/**
 * 御朱印の写真を R2 に保存し、キーを返す（Issue #227 S4b）。
 *
 * 保存先はここだけなので、失敗は必ず例外にする。黙って進むと写真の無い記録ができる。
 * 呼び出し側（useRecordForm / useStampDetail）は、例外なら記録を作らず入力を残す
 */
export async function uploadStampImage(userId: string, imageUri: string): Promise<string> {
  // ⚠ 先に JPEG にしておくこと。iPhone の写真は HEIC で、picker の複数選択は
  //   それをそのまま返す。HEIC のまま上げると Web で表示できず、サーバ側で
  //   触るにも毎回復号が要る（Issue #196）
  const bytes = await new File(await toUploadableJpeg(imageUri)).bytes();

  try {
    const signed = await withRetry(() => signR2Upload(userId, bytes.length));
    // 同じ URL に送り直す。1回目が実は届いていても、同じ写真で上書きされるだけ
    await withRetry(() => putToR2(signed.url, bytes));
    return signed.path;
  } catch (error) {
    throw new Error(
      `写真を保存できませんでした。通信の状態を確かめて、もう一度お試しください（${describeSupabaseError(error)}）`
    );
  }
}

export async function createStamp(params: {
  userId: string;
  spotId: string;
  imagePath: string;
  visitedAt: string;
  memo?: string;
  isPublic?: boolean;
}): Promise<Stamp> {
  const { data, error } = await supabase
    .from('stamps')
    .insert({
      user_id: params.userId,
      spot_id: params.spotId,
      image_path: params.imagePath,
      visited_at: params.visitedAt,
      memo: params.memo ?? null,
      is_public: params.isPublic ?? false,
    })
    .select()
    .single();

  if (error) {
    throw new Error(describeSupabaseError(error, '記録の保存に失敗しました'));
  }

  return data as Stamp;
}

export async function fetchAllStamps(userId: string, limit?: number): Promise<StampWithSpot[]> {
  const query = supabase
    .from('stamps')
    .select('*, spots!inner(name, type)')
    .eq('user_id', userId)
    .order('visited_at', { ascending: false })
    // まとめて登録した1組が、御朱印帳を開くたびに並び替わらないようにする
    .order('created_at', { ascending: false });

  // limit を渡さない呼び出しは今までと1文字も変わらないクエリを投げる（御朱印帳が全件を要る）
  const { data, error } = await (limit === undefined ? query : query.limit(limit));

  if (error) {
    console.warn('fetchAllStamps error:', error.message);
    return [];
  }
  return data as StampWithSpot[];
}

/**
 * 県別シート用。その県で授かった御朱印だけを新しい順に。
 *
 * 並びは御朱印帳（fetchAllStamps）と同じ visited_at → created_at にする。
 * 同じ御朱印が画面ごとに違う順で出ると、探しているものを見失う。
 */
export async function fetchStampsByPrefecture(
  userId: string,
  prefecture: string
): Promise<StampWithSpot[]> {
  const { data, error } = await supabase
    .from('stamps')
    .select('*, spots!inner(name, type, prefecture)')
    .eq('user_id', userId)
    .eq('spots.prefecture', prefecture)
    .order('visited_at', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('fetchStampsByPrefecture error:', error.message);
    return [];
  }
  return data as StampWithSpot[];
}

export async function fetchStampById(stampId: string): Promise<StampWithSpot> {
  const { data, error } = await supabase
    .from('stamps')
    .select('*, spots!inner(name, type)')
    .eq('id', stampId)
    .single();

  if (error) {
    throw new Error(error.message);
  }
  return data as StampWithSpot;
}

/**
 * 変換した写真が出せないときの控え。R2 の原本を指す（Issue #227 S4b）。
 * R2 にも無ければ、出す側（FallbackImage など）が legacyStampUrl で Supabase の原本を見る
 */
export function getStampImageUrl(imagePath: string): string {
  return stampOriginalUrl(imagePath);
}

export async function updateStamp(
  stampId: string,
  params: { visited_at?: string; memo?: string | null; is_public?: boolean; image_path?: string }
): Promise<StampWithSpot> {
  const { data, error } = await supabase
    .from('stamps')
    .update(params)
    .eq('id', stampId)
    .select('*, spots!inner(name, type)')
    .single();
  if (error) throw new Error(error.message);
  return data as StampWithSpot;
}

export async function fetchPublicStampsBySpotId(spotId: string): Promise<PublicStampWithUser[]> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let query = supabase
    .from('stamps')
    .select('*, profiles!stamps_user_id_profiles_fkey(display_name, avatar_url)')
    .eq('spot_id', spotId)
    .eq('is_public', true)
    .order('visited_at', { ascending: false })
    .limit(20);

  if (user) {
    query = query.neq('user_id', user.id);
  }

  const { data, error } = await query;
  if (error) {
    console.warn('fetchPublicStampsBySpotId error:', error.message);
    return [];
  }
  return data as PublicStampWithUser[];
}

/**
 * 一覧で使う小さい方の URL（Issue #194 → #227 S4a で R2 の変換に切り替え）。
 *
 * R2 に原本が無い（旧バージョンのアプリが Supabase にだけ上げた）ときは 404 になる。
 * 呼び出し側は onError で getStampImageUrl（Supabase の原本）に落として表示を続けること
 */
export function getStampThumbUrl(imagePath: string): string {
  return stampTransformUrl(imagePath, 400, 70);
}

/**
 * 詳細・Web で使う方の URL（Issue #196 → #227 S4a で R2 の変換に切り替え）。
 *
 * 原本が HEIC でも変換を通せば表示できる形式で返る。R2 に無ければ 404 になるので、
 * 呼び出し側は元の写真に落として表示を続けること
 */
export function getStampViewUrl(imagePath: string): string {
  return stampTransformUrl(imagePath, 1200, 78);
}

async function deleteFromSupabaseStorage(imagePath: string): Promise<void> {
  // 縮小版も一緒に片付ける。残すと持ち主のいないファイルが溜まる。
  // 無いファイルを渡しても remove はエラーにならない
  const { error } = await supabase.storage
    .from('goshuin-images')
    .remove([
      imagePath,
      stampVariantPath(imagePath, THUMB_DIR),
      stampVariantPath(imagePath, VIEW_DIR),
    ]);
  if (error) throw new Error(error.message);
}

/**
 * Supabase と R2 の両方から消す。前の版で記録した写真は両方にあり、古い版は今も
 * Supabase に上げるため（Issue #227 S4b）。片方が失敗しても、もう片方は消しにいく
 */
export async function deleteStampImage(imagePath: string): Promise<void> {
  const results = await Promise.allSettled([
    deleteFromSupabaseStorage(imagePath),
    withRetry(() => deleteFromR2([imagePath])),
  ]);
  const failed = results.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
}

/**
 * 行を先に消してから画像を消す。逆順だと、行の削除に失敗したときに
 * 画像だけ消えて「画像の出ない御朱印」がギャラリーに残る。
 * この順なら失敗時に残るのは孤児画像だけで、ユーザーから見た表示は壊れない
 */
export async function deleteStamp(stampId: string, imagePath: string): Promise<void> {
  const { error } = await supabase.from('stamps').delete().eq('id', stampId);
  if (error) throw new Error(error.message);
  await deleteStampImage(imagePath);
}
