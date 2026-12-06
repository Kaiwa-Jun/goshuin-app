import React from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet } from 'react-native';
import { render, fireEvent, act, within } from '@testing-library/react-native';

import { CollectionScreen } from '../CollectionScreen';
import { JapanMap } from '@components/collection/JapanMap';
import { colors } from '@theme/colors';
import type { CollectionStackScreenProps } from '@/navigation/types';
import type { AnnualYearSummary } from '@utils/annualReport';

/* react-native-svg は fill を ARGB の数値に正規化する（JapanMap.test.tsx と同じ） */
const asPayload = (hex: string) => 0xff000000 + parseInt(hex.slice(1), 16);

jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
  const RN = require('react-native');
  return {
    SafeAreaView: RN.View,
    SafeAreaProvider: RN.View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

let mockAuth: { user: { id: string } | null; isAuthenticated: boolean } = {
  user: { id: 'user-1' },
  isAuthenticated: true,
};

jest.mock('@hooks/useAuth', () => ({
  useAuth: () => mockAuth,
}));

let mockCollectionStats = {
  spotCount: 10,
  stampCount: 25,
  regionStats: [
    { prefecture: '宮城県', visitedCount: 5, stampCount: 9, totalCount: 10 },
    { prefecture: '東京都', visitedCount: 3, stampCount: 16, totalCount: 20 },
  ],
  recentStamps: [
    {
      id: 'stamp-1',
      image_path: 'a.jpg',
      visited_at: '2026-09-20',
      memo: null,
      spots: { name: '湯島天満宮', type: 'shrine' },
    },
  ],
  badgeProgress: {
    visitCount: 10,
    longestTsukimairi: 3,
    seasonCount: 2,
    maxSameDayVisits: 1,
  },
  tsukimairi: [] as unknown[],
  mouSukoshi: [] as unknown[],
  pilgrimageProgress: [
    {
      id: 'pilgrimage-1',
      name: '四国八十八ヶ所',
      description: null,
      category: null,
      totalSpots: 88,
      visitedCount: 12,
    },
    {
      id: 'pilgrimage-2',
      name: '西国三十三所',
      description: null,
      category: null,
      totalSpots: 33,
      visitedCount: 5,
    },
  ],
  isLoading: false,
  error: null,
  refetch: jest.fn(),
  annualReports: { card: null as AnnualYearSummary | null, shelf: [] as AnnualYearSummary[] },
};

// 月参りのお知らせ（#347）。OS の許可や端末の保存を読みにいかない
const mockReminderSetting = { shouldOffer: false, enable: jest.fn() };
jest.mock('@hooks/useTsukimairiReminderSetting', () => ({
  useTsukimairiReminderSetting: () => mockReminderSetting,
}));

jest.mock('@hooks/useCollectionStats', () => ({
  useCollectionStats: () => mockCollectionStats,
}));

// あゆみの一言の県（#327）。位置と寺社を取りにいかない
const mockUseNearestPrefecture = jest.fn(() => ({
  prefecture: null as string | null,
  isResolved: false,
}));
jest.mock('@hooks/useNearestPrefecture', () => ({
  useNearestPrefecture: () => mockUseNearestPrefecture(),
}));

const mockRemoveFromWishlist = jest.fn().mockResolvedValue(undefined);

jest.mock('@services/wishlist', () => ({
  removeFromWishlist: (...args: unknown[]) => mockRemoveFromWishlist(...args),
}));

jest.mock('@services/badges', () => ({
  isEarned: (condition: { threshold?: number }, progress: { visitCount: number }) =>
    progress.visitCount >= (condition.threshold ?? 0),
  distanceOf: (condition: { threshold?: number }, progress: { visitCount: number }) => ({
    current: progress.visitCount,
    target: condition.threshold ?? 0,
    unit: '箇所',
  }),
  // 未獲得は満願(12)と全国制覇(100)。近いのは満願
  nearestUnearned: () => ({
    id: 'mangan',
    condition: { type: 'tsukimairi', threshold: 12 },
  }),
  getAllBadges: () => [
    {
      id: 'first-stamp',
      name: '初めての御朱印',
      description: '初めての御朱印を記録しました',
      mark: 'ichi',
      axis: 'count',
      condition: { type: 'visit_count', threshold: 1 },
    },
    {
      id: 'visit-5',
      name: '5箇所達成',
      description: '5箇所の神社仏閣を訪れました',
      mark: 'go',
      axis: 'count',
      condition: { type: 'visit_count', threshold: 5 },
    },
    {
      id: 'visit-10',
      name: '10箇所達成',
      description: '10箇所の神社仏閣を訪れました',
      mark: 'juu',
      axis: 'count',
      condition: { type: 'visit_count', threshold: 10 },
    },
    {
      id: 'mangan',
      name: '満願',
      description: 'ひとつの寺社に12ヶ月',
      mark: 'mangan',
      axis: 'practice',
      condition: { type: 'tsukimairi', threshold: 12 },
    },
    {
      id: 'visit-100',
      name: '全国制覇',
      description: '100箇所の神社仏閣を訪れました',
      mark: 'hyaku',
      axis: 'count',
      condition: { type: 'visit_count', threshold: 100 },
    },
  ],
}));

const mockNavigate = jest.fn();
const mockParentNavigate = jest.fn();
const mockNavigation = {
  navigate: mockNavigate,
  goBack: jest.fn(),
  getParent: jest.fn(() => ({ navigate: mockParentNavigate })),
} as unknown as CollectionStackScreenProps<'CollectionList'>['navigation'];

const mockRoute = {
  key: 'test',
  name: 'CollectionList' as const,
  params: undefined,
} as unknown as CollectionStackScreenProps<'CollectionList'>['route'];

describe('CollectionScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // 塗り広がりは JapanMap のテストで見る。ここでは最後の状態を見たい
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true as never);
    mockAuth = { user: { id: 'user-1' }, isAuthenticated: true };
    mockCollectionStats = {
      spotCount: 10,
      stampCount: 25,
      regionStats: [
        { prefecture: '宮城県', visitedCount: 5, stampCount: 9, totalCount: 10 },
        { prefecture: '東京都', visitedCount: 3, stampCount: 16, totalCount: 20 },
      ],
      recentStamps: [
        {
          id: 'stamp-1',
          image_path: 'a.jpg',
          visited_at: '2026-09-20',
          memo: null,
          spots: { name: '湯島天満宮', type: 'shrine' },
        },
      ],
      badgeProgress: {
        visitCount: 10,
        longestTsukimairi: 3,
        seasonCount: 2,
        maxSameDayVisits: 1,
      },
      tsukimairi: [],
      mouSukoshi: [] as unknown[],
      pilgrimageProgress: [
        {
          id: 'pilgrimage-1',
          name: '四国八十八ヶ所',
          description: null,
          category: null,
          totalSpots: 88,
          visitedCount: 12,
        },
        {
          id: 'pilgrimage-2',
          name: '西国三十三所',
          description: null,
          category: null,
          totalSpots: 33,
          visitedCount: 5,
        },
      ],
      isLoading: false,
      error: null,
      refetch: jest.fn(),
      annualReports: { card: null, shelf: [] },
    };
  });

  it('renders the header', () => {
    const { getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    expect(getByText('あゆみ')).toBeTruthy();
  });

  it('地図が出て、塗られた県の数と通算の枚数が並ぶ', async () => {
    const { getByTestId, getAllByTestId, getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    await act(async () => {});

    expect(getByTestId('ayumi-map-card')).toBeTruthy();
    expect(getAllByTestId(/^prefecture-/)).toHaveLength(47);
    expect(getByText('2')).toBeTruthy();
    expect(getByText('/ 47 都道府県')).toBeTruthy();
    expect(getByText('25')).toBeTruthy();
  });

  // 色に載せる意味は枚数ひとつだけ。凡例も枚数の段にする
  it('凡例が枚数の段になっている', async () => {
    const { getByText, getAllByTestId } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    await act(async () => {});

    expect(getByText('まだ 45')).toBeTruthy();
    expect(getByText('1〜2枚')).toBeTruthy();
    expect(getByText('3〜5枚')).toBeTruthy();
    expect(getByText('6枚〜')).toBeTruthy();
    expect(
      getAllByTestId('ayumi-legend-swatch').map(
        el => StyleSheet.flatten(el.props.style).backgroundColor
      )
    ).toEqual([
      colors.prefectureFill.empty,
      colors.prefectureFill.tier1,
      colors.prefectureFill.tier2,
      colors.prefectureFill.tier3,
    ]);
  });

  it('「いちばん新しい」を地図に出さない', () => {
    const { queryByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    expect(queryByText('いちばん新しい')).toBeNull();
  });

  // シートではなく画面。行き止まりにしない
  it('県をタップすると県別の画面へ進む', () => {
    const { getByTestId } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    fireEvent.press(getByTestId('prefecture-東京都'));

    expect(mockNavigate).toHaveBeenCalledWith('PrefectureDetail', { prefecture: '東京都' });
  });

  it('最近の参拝が出て、「すべて見る」で御朱印帳へ渡す', () => {
    const { getByTestId, getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    expect(getByTestId('recent-visits-section')).toBeTruthy();
    expect(getByText('湯島天満宮')).toBeTruthy();

    fireEvent.press(getByTestId('recent-visits-see-all'));

    expect(mockParentNavigate).toHaveBeenCalledWith('GalleryTab', { screen: 'Gallery' });
  });

  it('最近の参拝が0件なら、そのセクションごと出さない', () => {
    mockCollectionStats = { ...mockCollectionStats, recentStamps: [] };
    const { queryByTestId } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    expect(queryByTestId('recent-visits-section')).toBeNull();
  });

  /*
   * 地図が地域別と同じことを県単位で見せるので、集計カードと地域別は消した。
   * 文言が残っていると同じ数字が2箇所に出る
   */
  it('集計カードと地域別セクションが無い', () => {
    const { queryByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    expect(queryByText('これまでの達成')).toBeNull();
    expect(queryByText('御朱印（枚）')).toBeNull();
    expect(queryByText('地域別')).toBeNull();
    expect(queryByText('北海道・東北')).toBeNull();
  });

  // 空の地図そのものが「これから塗る」の予告になる。説明文で埋めない
  it('0件でも47県の地図を出し、説明文で埋めない', async () => {
    mockCollectionStats = { ...mockCollectionStats, regionStats: [] };
    const { getAllByTestId, getByText, queryByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    await act(async () => {});
    expect(getAllByTestId(/^prefecture-/)).toHaveLength(47);
    expect(getByText('まだ 47')).toBeTruthy();
    expect(queryByText('御朱印を記録すると地域別の統計が表示されます')).toBeNull();
  });

  it('バッジが BADGE_DEFINITIONS に基づいて表示される', () => {
    const { getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    expect(getByText('印')).toBeTruthy();
    expect(getByText('初めての御朱印')).toBeTruthy();
    expect(getByText('5箇所達成')).toBeTruthy();
    expect(getByText('10箇所達成')).toBeTruthy();
    expect(getByText('全国制覇')).toBeTruthy();
  });

  /*
   * 訪問数だけだと物語が1本しかない。軸で分けて、性質の違いを見せる
   */
  it('バッジを軸ごとに分けて出す', () => {
    const { getByTestId, getByText, queryByTestId } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    expect(getByTestId('badge-axis-practice')).toBeTruthy();
    expect(getByTestId('badge-axis-count')).toBeTruthy();
    expect(getByText('作法')).toBeTruthy();
    expect(getByText('訪問数')).toBeTruthy();
    // 旅のしかたのバッジを1つも持っていなければ、その見出しは出さない
    expect(queryByTestId('badge-axis-journey')).toBeNull();
  });

  // 未獲得を鍵で塞ぐと、何を目指せばいいか分からなくなる
  it('未獲得も同じ印のまま、「まだ押されていない」色で出す', () => {
    const { getByTestId } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    const markFill = (id: string) =>
      within(getByTestId(`badge-${id}`)).getByTestId('seal-mark').props.fill?.payload;

    // 満願は未獲得。鍵に差し替えず、満願の印のまま薄く出す
    expect(markFill('mangan')).toBe(asPayload(colors.sealEmpty));
    expect(markFill('first-stamp')).toBe(asPayload(colors.seal));
  });

  /*
   * 押されているかどうかが朱と灰の違いだけだと、色が見分けられない人に
   * 伝わらない。薄い灰は白地とのコントラストも低い
   */
  it('押されているかを、色だけでなく読み上げでも伝える', () => {
    const { getByTestId } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    expect(getByTestId('badge-first-stamp').props.accessibilityLabel).toBe(
      '初めての御朱印、獲得済み'
    );
    expect(getByTestId('badge-mangan').props.accessibilityLabel).toBe('満願、まだ');
  });

  /*
   * 9個しかないのに横スクロールが3本あって、スクロールの先は
   * 見えていないのと同じだった
   */
  it('印は横スクロールせず、ぜんぶ並べる', () => {
    const { getAllByTestId, getByTestId, getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    // 軸の中に横スクロールが1つも無い（スクロールの先は見えていないのと同じ）
    for (const axis of ['practice', 'count']) {
      const inAxis = within(getByTestId(`badge-axis-${axis}`));
      expect(inAxis.UNSAFE_queryAllByType(ScrollView).filter(v => v.props.horizontal)).toHaveLength(
        0
      );
    }

    // モックの5個ぜんぶが出ている。軸ごとの内訳も見る
    expect(getAllByTestId(/^badge-(?!axis|remaining)/)).toHaveLength(5);
    expect(
      within(getByTestId('badge-axis-count')).getAllByTestId(/^badge-(?!axis|remaining)/)
    ).toHaveLength(4);
    expect(
      within(getByTestId('badge-axis-practice')).getAllByTestId(/^badge-(?!axis|remaining)/)
    ).toHaveLength(1);
    expect(getByText('3 / 5')).toBeTruthy();
  });

  // 未獲得ぜんぶに残りを並べると、記録を見に来た画面が催促になる
  it('「あと何回」は、いちばん近い1つにだけ出す', () => {
    const { getAllByTestId, getByTestId, getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );

    expect(getAllByTestId(/^badge-remaining-/)).toHaveLength(1);
    expect(getByTestId('badge-remaining-mangan')).toBeTruthy();
    expect(getByText('あと2箇所')).toBeTruthy();
  });

  it('巡礼チャレンジセクションが表示される', () => {
    const { getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    expect(getByText('巡礼チャレンジ')).toBeTruthy();
    expect(getByText('四国八十八ヶ所')).toBeTruthy();
    expect(getByText('12/88')).toBeTruthy();
  });

  it('巡礼チャレンジが空の場合は空状態を表示する', () => {
    mockCollectionStats = { ...mockCollectionStats, pilgrimageProgress: [] };
    const { getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    expect(getByText('巡礼チャレンジに挑戦してみましょう')).toBeTruthy();
  });

  it('巡礼カードをタップすると PilgrimageDetail に遷移する', () => {
    const { getByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    fireEvent.press(getByText('四国八十八ヶ所'));
    expect(mockNavigate).toHaveBeenCalledWith('PilgrimageDetail', {
      pilgrimageId: 'pilgrimage-1',
      pilgrimageName: '四国八十八ヶ所',
    });
  });

  it('他の巡礼トグルを押すと追加の巡礼が表示される', () => {
    const { getByText, queryByText } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    // 最初は西国三十三所は非表示
    expect(queryByText('西国三十三所')).toBeNull();
    // トグルを押す
    fireEvent.press(getByText('他の巡礼を見る (1)'));
    // 西国三十三所が表示される
    expect(getByText('西国三十三所')).toBeTruthy();
  });

  describe('行きたいリストの移設（Issue #123）', () => {
    it('行きたいリストの見出しが無い', () => {
      const { queryByText } = render(
        <CollectionScreen navigation={mockNavigation} route={mockRoute} />
      );
      expect(queryByText('行きたいリスト')).toBeNull();
    });

    it('行きたいのカードが描画されない', () => {
      const { queryByText, queryByTestId } = render(
        <CollectionScreen navigation={mockNavigation} route={mockRoute} />
      );
      expect(queryByTestId('wishlist-item-spot-1')).toBeNull();
      expect(queryByText('伊勢神宮')).toBeNull();
    });

    it('獲得バッジと巡礼チャレンジは残る', () => {
      const { getByText } = render(
        <CollectionScreen navigation={mockNavigation} route={mockRoute} />
      );
      expect(getByText('印')).toBeTruthy();
      expect(getByText('巡礼チャレンジ')).toBeTruthy();
    });
  });

  describe('未ログイン時のゲストカード', () => {
    beforeEach(() => {
      mockAuth = { user: null, isAuthenticated: false };
    });

    it('ゲストカードとタイトル・説明を表示する', () => {
      const { getByTestId, getByText } = render(
        <CollectionScreen navigation={mockNavigation} route={mockRoute} />
      );
      expect(getByTestId('collection-guest-empty-state')).toBeTruthy();
      expect(getByText('記録するとここに集計されます')).toBeTruthy();
      expect(
        getByText('訪れた寺社の数・都道府県の埋まり方・巡礼の進捗・印が自動でたまります')
      ).toBeTruthy();
    });

    it('CTA を押すと Login へ navigate する', () => {
      const { getByTestId } = render(
        <CollectionScreen navigation={mockNavigation} route={mockRoute} />
      );
      fireEvent.press(getByTestId('collection-login-cta'));
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith('Login');
    });

    it('データ0件でも既存セクションがプレビューとして残る', () => {
      mockCollectionStats = {
        spotCount: 0,
        stampCount: 0,
        regionStats: [],
        recentStamps: [],
        badgeProgress: {
          visitCount: 10,
          longestTsukimairi: 3,
          seasonCount: 2,
          maxSameDayVisits: 1,
        },
        tsukimairi: [],
        mouSukoshi: [] as unknown[],
        pilgrimageProgress: [],
        isLoading: false,
        error: null,
        refetch: jest.fn(),
        annualReports: { card: null, shelf: [] },
      };
      const { getByText, queryByTestId } = render(
        <CollectionScreen navigation={mockNavigation} route={mockRoute} />
      );
      // 未ログインでは地図を出さない（ゲストカードが受ける）
      expect(queryByTestId('ayumi-map-card')).toBeNull();
      expect(getByText('印')).toBeTruthy();
      expect(getByText('巡礼チャレンジに挑戦してみましょう')).toBeTruthy();
    });
  });

  it('ログイン済みのときゲストカードを表示しない', () => {
    const { queryByTestId } = render(
      <CollectionScreen navigation={mockNavigation} route={mockRoute} />
    );
    expect(queryByTestId('collection-guest-empty-state')).toBeNull();
  });
});

describe('地図を触っている間は画面が動かない', () => {
  /*
   * iOS の ScrollView はネイティブのジェスチャなので、JS 側で指を引き取っても
   * 一緒に動く。地図から合図をもらって縦スクロールを止める。
   * 「指が触れたら合図を出す」側は JapanMap のテストで見ている
   */
  it('地図からの合図で縦スクロールを止め、戻す', () => {
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    const map = tree.UNSAFE_getByType(JapanMap);

    expect(tree.getByTestId('ayumi-scroll').props.scrollEnabled).toBe(true);

    act(() => map.props.onInteraction(true));
    expect(tree.getByTestId('ayumi-scroll').props.scrollEnabled).toBe(false);

    act(() => map.props.onInteraction(false));
    expect(tree.getByTestId('ayumi-scroll').props.scrollEnabled).toBe(true);
  });
});

describe('上の数字が、塗り広がりに合わせて増える', () => {
  // 数字だけ最初から最終値だと、塗り広がりと噛み合わない
  it('地図が塗った県の数を、そのまま上に出す', () => {
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    const map = tree.UNSAFE_getByType(JapanMap);

    act(() => map.props.onRevealed(0));
    expect(tree.getByText('0')).toBeTruthy();
    expect(tree.getByText('まだ 47')).toBeTruthy();

    act(() => map.props.onRevealed(1));
    expect(tree.getByText('1')).toBeTruthy();
    expect(tree.getByText('まだ 46')).toBeTruthy();
  });
});

describe('もう少し（Issue #245）', () => {
  const base = mockCollectionStats;
  afterEach(() => {
    mockCollectionStats = base;
    mockAuth = { user: { id: 'user-1' }, isAuthenticated: true };
  });

  const area = {
    kind: 'area',
    label: '仙台',
    months: 7,
    spots: [
      {
        id: 'rinnoji',
        name: '輪王寺',
        address: '宮城県仙台市青葉区北山1-14-1',
        type: 'temple',
        distanceKm: 1.8,
      },
    ],
    alsoInCourse: [],
  };
  const withRows = (rows: unknown[]) => {
    mockCollectionStats = { ...base, mouSukoshi: rows };
  };

  it('行があれば、地図のカードより上にカードが出る', () => {
    withRows([area]);
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    const scroll = tree.getByTestId('ayumi-scroll');
    const ids: string[] = [];
    const walk = (n: { props?: { testID?: string }; children?: unknown[] } | string) => {
      if (typeof n === 'string') return;
      if (n.props?.testID) ids.push(n.props.testID);
      (n.children as never[] | undefined)?.forEach(walk);
    };
    walk(scroll as never);
    expect(ids.indexOf('mou-sukoshi')).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf('mou-sukoshi')).toBeLessThan(ids.indexOf('ayumi-map-card'));
  });

  it('行が無ければカードは出ない', () => {
    withRows([]);
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    expect(tree.queryByTestId('mou-sukoshi')).toBeNull();
    expect(tree.queryByText('もう少し')).toBeNull();
  });

  it('エリアの行を押すとシートが開き、寺社を押すと地図でその寺社へ', () => {
    withRows([area]);
    mockParentNavigate.mockClear();
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    expect(tree.queryByTestId('frequent-area-sheet')).toBeNull();

    fireEvent.press(tree.getByTestId('mou-sukoshi-area'));
    expect(tree.getByText('よく行く、仙台のまわり')).toBeTruthy();

    fireEvent.press(tree.getByTestId('area-spot-rinnoji'));
    expect(mockParentNavigate).toHaveBeenCalledWith('MapTab', {
      screen: 'Map',
      params: { focusSpotId: 'rinnoji' },
    });
  });

  it('巡礼の行を押すと巡礼の詳細へ', () => {
    withRows([
      {
        kind: 'pilgrimage',
        pilgrimage: {
          id: 'p1',
          name: '仙台六芒星巡り',
          description: null,
          category: null,
          totalSpots: 6,
          visitedCount: 5,
        },
        remaining: 1,
      },
    ]);
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    fireEvent.press(tree.getByTestId('mou-sukoshi-pilgrimage-p1'));
    expect(mockNavigation.navigate).toHaveBeenCalledWith('PilgrimageDetail', {
      pilgrimageId: 'p1',
      pilgrimageName: '仙台六芒星巡り',
    });
  });

  it('印の行を押すと、印の欄までスクロールする', () => {
    withRows([
      {
        kind: 'seal',
        badge: { id: 'visit-50', name: '50箇所達成', mark: 'gojuu' },
        remaining: 7,
        unit: '箇所',
      },
    ]);
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    const scroll = tree.UNSAFE_getByType(ScrollView);
    const scrollTo = jest.fn();
    // ScrollView の実体の scrollTo を差し替える
    (scroll as unknown as { instance: { scrollTo: jest.Mock } }).instance.scrollTo = scrollTo;
    fireEvent(tree.getByTestId('seal-card'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 820, width: 0, height: 0 } },
    });

    fireEvent.press(tree.getByTestId('mou-sukoshi-seal'));
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ y: expect.any(Number), animated: true })
    );
    expect(scrollTo.mock.calls[0][0].y).toBeLessThanOrEqual(820);
  });

  it('未ログインではカードを出さない', () => {
    mockAuth = { user: null, isAuthenticated: false };
    withRows([area]);
    const guest = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    expect(guest.queryByTestId('mou-sukoshi')).toBeNull();
  });
});

/* Issue #274 AC-47・48: 年報の入口。12月はいちばん上のカード、1月からはいちばん下の欄 */
describe('年報の入口', () => {
  const base = mockCollectionStats;

  type Node = { props?: { testID?: string }; children?: (Node | string)[] };

  /** その要素の中で最初に見つかる testID（部品の外側の testID） */
  const firstTestID = (node: Node | string): string | undefined => {
    if (typeof node === 'string') return undefined;
    if (node.props?.testID) return node.props.testID;
    for (const child of node.children ?? []) {
      const found = firstTestID(child);
      if (found) return found;
    }
    return undefined;
  };

  /** スクロールの中身の、いちばん外側の要素を順に（testID の無い要素は undefined） */
  const topLevel = (tree: ReturnType<typeof render>) => {
    // RCTScrollView → 中身の View（部品）→ 中身の View（host）→ 並んだ要素
    const scroll = tree.getByTestId('ayumi-scroll') as unknown as Node;
    const content = (scroll.children?.[0] as Node).children?.[0] as Node;
    return (content.children ?? []).map(firstTestID);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth = { user: { id: 'user-1' }, isAuthenticated: true };
  });

  afterEach(() => {
    mockCollectionStats = base;
    mockAuth = { user: { id: 'user-1' }, isAuthenticated: true };
  });

  it('AC-47: 12月のカードはスクロールの中身のいちばん上（もう少し より前）。押すと年報', () => {
    mockCollectionStats = {
      ...base,
      mouSukoshi: [
        {
          kind: 'seal',
          badge: { id: 'visit-30', name: '30箇所達成', mark: 'sanjuu' },
          remaining: 2,
          unit: '箇所',
        },
      ] as unknown[],
      annualReports: { card: { year: 2026, spots: 6, stamps: 8 }, shelf: [] },
    };
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);

    const ids = topLevel(tree);
    expect(ids[0]).toBe('ayumi-annual-card');
    expect(ids.indexOf('mou-sukoshi')).toBeGreaterThan(0);
    expect(tree.getByText('12月の特別編')).toBeTruthy();
    expect(tree.getByText('2026年のふりかえり')).toBeTruthy();
    expect(tree.getByText('6社・8枚の一年を、動くふりかえりで')).toBeTruthy();

    fireEvent.press(tree.getByTestId('ayumi-annual-card'));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('AnnualReport', { year: 2026 });
  });

  it('AC-48: ふりかえりの欄は巡礼チャレンジの後（いちばん下）。新しい年から', () => {
    mockCollectionStats = {
      ...base,
      annualReports: {
        card: null,
        shelf: [
          { year: 2027, spots: 3, stamps: 4 },
          { year: 2026, spots: 6, stamps: 8 },
        ],
      },
    };
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);

    const ids = topLevel(tree);
    expect(ids[ids.length - 1]).toBe('ayumi-annual-section');
    expect(within(tree.getByTestId('ayumi-annual-section')).getByText('ふりかえり')).toBeTruthy();
    const rows = tree.getAllByTestId(/^ayumi-annual-row-\d+$/).map(el => el.props.testID);
    expect(rows).toEqual(['ayumi-annual-row-2027', 'ayumi-annual-row-2026']);
    expect(within(tree.getByTestId('ayumi-annual-row-2026')).getByText('6社・8枚')).toBeTruthy();

    fireEvent.press(tree.getByTestId('ayumi-annual-row-2026'));
    expect(mockNavigate).toHaveBeenCalledWith('AnnualReport', { year: 2026 });
  });

  it('AC-48: ふりかえりの見出しは巡礼チャレンジと同じ見た目', () => {
    mockCollectionStats = {
      ...base,
      annualReports: { card: null, shelf: [{ year: 2026, spots: 6, stamps: 8 }] },
    };
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    expect(StyleSheet.flatten(tree.getByText('ふりかえり').props.style)).toEqual(
      StyleSheet.flatten(tree.getByText('巡礼チャレンジ').props.style)
    );
  });

  it('AC-48: 入口が無ければ、カードも欄も出ない', () => {
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    expect(tree.queryByTestId('ayumi-annual-card')).toBeNull();
    expect(tree.queryByTestId('ayumi-annual-section')).toBeNull();
  });

  it('AC-48: ゲストにはデータがあっても出さない。画面に「年報」の字は無い', () => {
    mockAuth = { user: null, isAuthenticated: false };
    mockCollectionStats = {
      ...base,
      annualReports: {
        card: { year: 2026, spots: 6, stamps: 8 },
        shelf: [{ year: 2025, spots: 1, stamps: 1 }],
      },
    };
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    expect(tree.queryByTestId('ayumi-annual-card')).toBeNull();
    expect(tree.queryByTestId('ayumi-annual-section')).toBeNull();
    expect(tree.queryByText(/年報/)).toBeNull();
  });

  it('AC-48: ログイン済みでも「年報」の字は出さない', () => {
    mockCollectionStats = {
      ...base,
      annualReports: {
        card: { year: 2026, spots: 6, stamps: 8 },
        shelf: [{ year: 2025, spots: 1, stamps: 1 }],
      },
    };
    const tree = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    expect(tree.queryByText(/年報/)).toBeNull();
  });
});

/* Issue #327: ログインしていて 0 枚なら、凡例の代わりに「最初の1枚で、〇〇に色が差します。」 */
describe('あゆみの一言（#327）', () => {
  const baseStats = mockCollectionStats;
  const renderAyumi = () =>
    render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);

  beforeEach(() => {
    mockAuth = { user: { id: 'user-1' }, isAuthenticated: true };
    mockCollectionStats = {
      ...baseStats,
      stampCount: 0,
      regionStats: [],
      isLoading: false,
      error: null,
    };
    mockUseNearestPrefecture.mockReset();
    mockUseNearestPrefecture.mockReturnValue({ prefecture: '京都府', isResolved: true });
  });
  afterEach(() => {
    mockCollectionStats = baseStats;
  });

  it('AC-50: 0 枚なら凡例の代わりに一言。地図はそのまま', () => {
    const r = renderAyumi();

    const note = r.getByTestId('ayumi-first-stamp-note');
    expect(note.props.children).toBe('最初の1枚で、京都府に色が差します。');
    expect(StyleSheet.flatten(note.props.style)).toEqual(
      expect.objectContaining({
        fontSize: 15,
        lineHeight: 22,
        color: colors.gray[700],
        textAlign: 'center',
      })
    );
    expect(r.queryAllByTestId('ayumi-legend-swatch')).toHaveLength(0);
    expect(r.getAllByTestId(/^prefecture-/)).toHaveLength(47);
  });

  it('AC-51: 県が分からなければ日本地図。決まるまでは一言も凡例も出さない', () => {
    mockUseNearestPrefecture.mockReturnValue({ prefecture: null, isResolved: true });
    const unknown = renderAyumi();
    expect(unknown.getByTestId('ayumi-first-stamp-note').props.children).toBe(
      '最初の1枚で、日本地図に色が差します。'
    );
    unknown.unmount();

    mockUseNearestPrefecture.mockReturnValue({ prefecture: null, isResolved: false });
    const pending = renderAyumi();
    expect(pending.queryByTestId('ayumi-first-stamp-note')).toBeNull();
    expect(pending.queryAllByTestId('ayumi-legend-swatch')).toHaveLength(0);
  });

  it('AC-52: 記録がある・読み込み中・読めなかったときは凡例。ゲストには出さない', () => {
    mockCollectionStats = { ...baseStats, stampCount: 25 };
    const withStamps = renderAyumi();
    expect(withStamps.queryByTestId('ayumi-first-stamp-note')).toBeNull();
    expect(withStamps.getAllByTestId('ayumi-legend-swatch')).toHaveLength(4);
    expect(mockUseNearestPrefecture).toHaveBeenCalledTimes(0);
    withStamps.unmount();

    mockCollectionStats = { ...baseStats, stampCount: 0, regionStats: [], isLoading: true };
    const loading = renderAyumi();
    expect(loading.queryByTestId('ayumi-first-stamp-note')).toBeNull();
    expect(loading.getAllByTestId('ayumi-legend-swatch')).toHaveLength(4);
    loading.unmount();

    mockCollectionStats = {
      ...baseStats,
      stampCount: 0,
      regionStats: [],
      error: 'x' as unknown as null,
    };
    const failed = renderAyumi();
    expect(failed.queryByTestId('ayumi-first-stamp-note')).toBeNull();
    expect(failed.getAllByTestId('ayumi-legend-swatch')).toHaveLength(4);
    failed.unmount();

    mockAuth = { user: null, isAuthenticated: false };
    mockCollectionStats = { ...baseStats, stampCount: 0, regionStats: [] };
    const guest = renderAyumi();
    expect(guest.queryByTestId('ayumi-first-stamp-note')).toBeNull();
  });
});

describe('月参りのお知らせ（#347）', () => {
  const baseStats = mockCollectionStats;
  const entry = {
    spotId: 's1',
    spotName: '金蛇水神社',
    current: 2,
    longest: 2,
    startMonth: '2026-10',
    remaining: 10,
    isMangan: false,
    lapCount: 1,
    monthsInLap: 2,
    isBroken: false,
    shouldShowCard: true,
  };

  afterEach(() => {
    mockReminderSetting.shouldOffer = false;
  });

  it('まだ聞いていなければ、月参りの一覧で先に説明してから聞く', () => {
    mockAuth = { user: { id: 'user-1' }, isAuthenticated: true };
    mockCollectionStats = { ...baseStats, tsukimairi: [entry] };
    mockReminderSetting.shouldOffer = true;
    const r = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    fireEvent.press(r.getByTestId('tsukimairi-reminder-enable'));
    expect(mockReminderSetting.enable).toHaveBeenCalled();
  });

  it('もう聞いたなら出さない', () => {
    mockAuth = { user: { id: 'user-1' }, isAuthenticated: true };
    mockCollectionStats = { ...baseStats, tsukimairi: [entry] };
    const r = render(<CollectionScreen navigation={mockNavigation} route={mockRoute} />);
    expect(r.getByTestId('tsukimairi-section')).toBeTruthy();
    expect(r.queryByTestId('tsukimairi-reminder-offer')).toBeNull();
  });
});
