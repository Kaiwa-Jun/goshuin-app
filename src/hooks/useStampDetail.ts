import { useState, useEffect, useCallback } from 'react';
import {
  fetchStampById,
  updateStamp,
  deleteStamp,
  uploadStampImage,
  deleteStampImage,
} from '@services/stamps';
import { rescheduleTsukimairiReminders } from '@services/tsukimairiReminder';
import type { StampWithSpot } from '@/types/supabase';

interface UseStampDetailReturn {
  stamp: StampWithSpot | null;
  isLoading: boolean;
  error: string | null;
  isUpdating: boolean;
  isDeleting: boolean;
  handleUpdate: (params: {
    visited_at?: string;
    memo?: string | null;
    newImageUri?: string;
  }) => Promise<StampWithSpot | null>;
  handleDelete: () => Promise<boolean>;
  refresh: () => void;
}

export function useStampDetail(stampId: string): UseStampDetailReturn {
  const [stamp, setStamp] = useState<StampWithSpot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  useEffect(() => {
    // 御朱印を選んでいない御朱印帳は空の ID で呼ぶ。問い合わせると 400 が返るだけなので読まない（#319）
    if (!stampId) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    (async () => {
      setIsLoading(true);
      setError(null);

      try {
        const data = await fetchStampById(stampId);
        if (!cancelled) {
          setStamp(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unknown error');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [stampId, refreshTrigger]);

  const handleUpdate = useCallback(
    async (params: {
      visited_at?: string;
      memo?: string | null;
      newImageUri?: string;
    }): Promise<StampWithSpot | null> => {
      setIsUpdating(true);
      setError(null);
      try {
        const { newImageUri, ...updateParams } = params;
        let updated: StampWithSpot;

        if (newImageUri && stamp) {
          const oldImagePath = stamp.image_path;
          const newImagePath = await uploadStampImage(stamp.user_id, newImageUri);

          try {
            updated = await updateStamp(stampId, {
              ...updateParams,
              image_path: newImagePath,
            });
            setStamp(updated);
          } catch (dbError) {
            // DB更新失敗時は新画像を削除してクリーンアップ
            try {
              await deleteStampImage(newImagePath);
            } catch {
              // クリーンアップ失敗は無視
            }
            throw dbError;
          }

          // 旧画像の削除（失敗してもデータ整合性は保たれている）
          try {
            await deleteStampImage(oldImagePath);
          } catch {
            console.warn('Failed to delete old image:', oldImagePath);
          }
        } else {
          updated = await updateStamp(stampId, updateParams);
          setStamp(updated);
        }

        // 参拝日を直すと月参りの数え方が変わる（Issue #347）
        if (updated && updateParams.visited_at !== undefined) void rescheduleTsukimairiReminders();
        return updated;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
        return null;
      } finally {
        setIsUpdating(false);
      }
    },
    [stampId, stamp]
  );

  const handleDelete = useCallback(async (): Promise<boolean> => {
    if (!stamp) return false;
    setIsDeleting(true);
    setError(null);
    try {
      await deleteStamp(stampId, stamp.image_path);
      void rescheduleTsukimairiReminders();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      return false;
    } finally {
      setIsDeleting(false);
    }
  }, [stampId, stamp]);

  const refresh = useCallback(() => {
    setRefreshTrigger(prev => prev + 1);
  }, []);

  return { stamp, isLoading, error, isUpdating, isDeleting, handleUpdate, handleDelete, refresh };
}
