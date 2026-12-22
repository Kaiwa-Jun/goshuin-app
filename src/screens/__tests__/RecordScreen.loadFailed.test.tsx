import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { SpotSelector } from '@components/record/SpotSelector';
import { useNearbySpots } from '@hooks/useNearbySpots';

/* 通信の失敗から画面の文までを、途中のフックとサービスを差し替えずに通す（1.4.1）。
   段ごとに差し替えたテストだけだと、サービスが失敗を空の一覧にして返していても気づけなかった */
jest.mock('@hooks/useLocation', () => {
  const location = { latitude: 35.68, longitude: 139.76 };
  return {
    useLocation: () => ({ location, isLoading: false, error: null, permissionStatus: 'granted' }),
  };
});

const mockRange = jest.fn();
jest.mock('@services/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ in: () => ({ order: () => ({ range: () => mockRange() }) }) }),
    }),
  },
}));

function Harness() {
  const s = useNearbySpots();
  return (
    <SpotSelector
      selectedSpot={null}
      nearbySpots={s.filteredSpots}
      searchQuery={s.searchQuery}
      onSearchQueryChange={s.setSearchQuery}
      onSelectSpot={jest.fn()}
      error={null}
      isLoading={s.isLoading}
      loadFailed={s.loadFailed}
    />
  );
}

it('寺社の一覧の通信に失敗したら「読み込めませんでした」と出る', async () => {
  mockRange.mockResolvedValue({ data: null, error: { message: 'Network request failed' } });
  const ui = render(<Harness />);
  fireEvent(ui.getByPlaceholderText('スポット名で検索'), 'focus');
  expect(ui.getByText('寺社を読み込んでいます…')).toBeTruthy();
  await waitFor(() =>
    expect(ui.getByText('寺社を読み込めませんでした。画面を開き直してください')).toBeTruthy()
  );
  expect(ui.queryByText('候補が見つかりません')).toBeNull();
});
