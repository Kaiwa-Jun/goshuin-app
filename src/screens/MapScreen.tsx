import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import {
  Animated,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type { NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, Map } from '@maplibre/maplibre-react-native';
import type {
  CameraRef,
  PressEvent,
  PressEventWithFeatures,
} from '@maplibre/maplibre-react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { User } from '@supabase/supabase-js';

import { PermissionStatus } from 'expo-location';
import { fetchSpotsByPrefecture } from '@services/spots';
import { FABButton } from '@components/animated/FABButton';
import { SearchBar } from '@components/common/SearchBar';
import { LoginPromptModal, type AfterLogin } from '@components/common/LoginPromptModal';
import { MAP_STYLE } from '@components/map/mapStyle';
import { SpotMapLayers } from '@components/map/SpotMapLayers';
import { CurrentLocationLayer } from '@components/map/CurrentLocationLayer';
import { RegionSpotSheet } from '@components/map/RegionSpotSheet';
import { FirstStampCard } from '@components/map/FirstStampCard';
import { SpotBottomSheet } from '@components/spot-detail/SpotBottomSheet';
import { useAuth } from '@hooks/useAuth';
import { useLocation } from '@hooks/useLocation';
import { useMountTransition } from '@hooks/useMountTransition';
import { useReduceMotion } from '@hooks/useReduceMotion';
import { useSpots } from '@hooks/useSpots';
import { useUserStamps } from '@hooks/useUserStamps';
import { useWishlist } from '@hooks/useWishlist';
import type { FocusRegion, MapStackScreenProps } from '@/navigation/types';
import type { Spot } from '@/types/supabase';
import { buildSpotSources, spotFilterIds } from '@utils/spotGeoJson';
import { nearbySpots, nearestPrefecture } from '@utils/firstStamp';
import { isNewAccount } from '@utils/newAccount';
import { colors } from '@theme/colors';
import { typography } from '@theme/typography';
import { spacing, borderRadius } from '@theme/spacing';
import { shadows } from '@theme/shadows';

type Props = MapStackScreenProps<'Map'>;
type FilterMode = 'all' | 'visited' | 'wishlist';

/** 起動時のズーム。旧実装の delta 0.015 相当（log2(360/0.015) ≈ 14.5） */
const INITIAL_ZOOM = 14.5;
/** スポットを選んだとき／検索から飛んだときの寄り */
const FOCUS_ZOOM = 15.5;
/** 地域（検索の場所の行）に寄せるときの余白。絞り込みで寄せるときと同じ */
const REGION_PADDING = { top: 140, right: 60, bottom: 200, left: 60 };
/** 地域を出していないとき。参照を固定して、ソースを作り直さない（Issue #311） */
const NO_FOCUS_IDS = new Set<string>();
/** 位置情報が取れないときの初期表示（東京駅） */
const FALLBACK_CENTER: [number, number] = [139.7671, 35.6812];
const FALLBACK_ZOOM = 9;

/** フィルタの開閉。閉じる方を短くして、待たされる感じを残さない */
const FILTER_OPEN_MS = 180;
const FILTER_CLOSE_MS = 130;

/** FAB の出入り。ピンをタップするたびに起きるので、目に留まらない程度に短く */
const FAB_OPEN_MS = 160;
const FAB_CLOSE_MS = 110;

/** 地図の出典（ⓘ）の今の位置。カードを出している間はカードの上へ逃がす（Issue #327 D-12） */
const ATTRIBUTION_POSITION = { bottom: 78, left: 8 };

/** ログインを聞いたきっかけ。ログインできたあとの行き先を決める（Issue #327 D-7） */
type PendingAfterLogin = { kind: 'record'; spotId?: string } | { kind: 'wish'; spotId: string };

export function MapScreen({ navigation, route }: Props) {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const {
    location,
    permissionStatus,
    refreshLocation,
    isLoading: isLocationLoading,
    error: locationError,
  } = useLocation();
  const {
    visitedSpotIds,
    isLoading: isVisitedLoading,
    isRefreshing: isVisitedRefreshing,
    loadFailed: visitedLoadFailed,
  } = useUserStamps();
  const { wishlistSpotIds, toggleWishlist, isLoading: isWishlistLoading } = useWishlist();
  const [prefectureSpots, setPrefectureSpots] = useState<Spot[]>([]);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const {
    spots,
    allSpots,
    isLoading: isSpotsLoading,
  } = useSpots(location, filterMode, visitedSpotIds, wishlistSpotIds);
  const filterIds = spotFilterIds(filterMode, visitedSpotIds, wishlistSpotIds);
  const displaySpots = useMemo(() => {
    if (prefectureSpots.length === 0) return spots;
    const ids = new Set(spots.map(s => s.id));
    // 都道府県検索の結果は useSpots を通らないので、ここで同じ絞り込みを掛ける。
    // 掛けないと、絞っているのにフィルタ対象外のピンが混ざる
    const additional = prefectureSpots.filter(
      s => !ids.has(s.id) && (!filterIds || filterIds.has(s.id))
    );
    return [...spots, ...additional];
  }, [spots, prefectureSpots, filterIds]);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const { mounted: filterMounted, progress: filterAnim } = useMountTransition(showFilter, {
    openMs: FILTER_OPEN_MS,
    closeMs: FILTER_CLOSE_MS,
  });
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  // 検索で寄せた地域（Issue #311）。その寺社を団子にせず・間引かずに出す。× と寺社の検索で消える
  const [activeRegion, setActiveRegion] = useState<FocusRegion | null>(null);
  // 地域の下の寺社の一覧。寺社を選ぶと閉じる（地域のピンは残す）
  const [regionSheetOpen, setRegionSheetOpen] = useState(false);
  const focusIds = useMemo(
    () => (activeRegion ? new Set(activeRegion.spotIds) : NO_FOCUS_IDS),
    [activeRegion]
  );
  // 一覧に出すのは地図にある寺社だけ（絞り込みで消えた寺社は数えない）
  const regionSpots = useMemo(
    () => (activeRegion ? displaySpots.filter(s => focusIds.has(s.id)) : []),
    [activeRegion, displaySpots, focusIds]
  );
  const showRegionSheet = activeRegion !== null && regionSheetOpen && regionSpots.length > 0;

  // ── 記録 0 枚の人の地図のカード（Issue #327） ──
  // 今いる所。許可がない・取れないときの location は仙台の既定値なので、県を名指すのに使わない（D-5）
  const origin =
    permissionStatus === PermissionStatus.GRANTED && locationError === null ? location : null;
  // いる県は絞り込みに関係なく全寺社から、近くの寺社は地図に出ている寺社から（D-5・D-6）
  const firstStampPrefecture = useMemo(
    () => nearestPrefecture(allSpots, origin),
    [allSpots, origin]
  );
  const nearby = useMemo(() => nearbySpots(displaySpots, origin), [displaySpots, origin]);
  // 位置と寺社を読み終えるまで言葉を決めない（最初に描いた言葉が後から変わらないように）
  const prefectureResolved = !isLocationLoading && (origin === null || !isSpotsLoading);
  // 0 枚と言い切れるときだけ（ログインの確かめ中・読み込み中・読めなかったときは出さない。D-2）
  const firstStampEligible =
    !isAuthLoading && !isVisitedLoading && !visitedLoadFailed && visitedSpotIds.size === 0;
  // 記録の画面へ進んだら、戻って取り直しが終わるまで出さない（1 枚目を記録した人に一瞬出さない。D-8）
  const [awaitingStampsRefresh, setAwaitingStampsRefresh] = useState(false);
  // ✕ はその回だけ（覚えない。D-4）
  const [cardDismissed, setCardDismissed] = useState(false);
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [cardHeight, setCardHeight] = useState<number | null>(null);
  const cardWanted = firstStampEligible && !awaitingStampsRefresh;
  const overlay = selectedSpotId !== null || showRegionSheet || nearbyOpen;
  const showFirstStampCard = cardWanted && !cardDismissed && prefectureResolved && !overlay;

  const visitedFetching = isVisitedLoading || isVisitedRefreshing;
  const sawStampsFetchRef = useRef(false);
  useEffect(() => {
    if (!awaitingStampsRefresh) return;
    if (visitedFetching) {
      sawStampsFetchRef.current = true;
      return;
    }
    if (!sawStampsFetchRef.current) return;
    sawStampsFetchRef.current = false;
    setAwaitingStampsRefresh(false);
  }, [awaitingStampsRefresh, visitedFetching]);

  // FAB はスポットを選ぶと引っ込む（地域の一覧と重なるので、一覧が出ている間も）。
  // 記録 0 枚でカードを出したい間も出さない（県の判定待ちの間も。入れ替わりのちらつきを避ける）。
  // 瞬時に消えると唐突なので出入りを描く
  const { mounted: fabMounted, progress: fabAnim } = useMountTransition(
    !overlay && !(cardWanted && !cardDismissed),
    { openMs: FAB_OPEN_MS, closeMs: FAB_CLOSE_MS }
  );
  // 地域の一覧は出たあとに mount されるので、一覧の中で読むと設定が間に合わない
  const reduceMotion = useReduceMotion();
  // 検索バーに出す名前。検索・履歴から飛んできたときとピンをタップしたときに入る。
  // selectedSpotId とは別に持つ。シートを閉じても消さず、× で消す
  const [searchLabel, setSearchLabel] = useState<string | null>(null);

  const cameraRef = useRef<CameraRef>(null);
  const insets = useSafeAreaInsets();

  // 地図に渡す GeoJSON。件数の上限もビューポート絞り込みも掛けない
  const { clustered, pinned } = useMemo(
    () => buildSpotSources({ spots: displaySpots, visitedSpotIds, wishlistSpotIds, focusIds }),
    [displaySpots, visitedSpotIds, wishlistSpotIds, focusIds]
  );

  const searchRowTop = insets.top + spacing.xs;
  // 検索行の直下。行きたいチップを外したので1段上がった
  const locationBannerTop = searchRowTop + 52;

  // 現在地が取れた最初の一度だけカメラを寄せる（以降はユーザーの操作を尊重する）
  const didCenterRef = useRef(false);
  useEffect(() => {
    if (!location || didCenterRef.current) return;
    didCenterRef.current = true;
    cameraRef.current?.flyTo({
      center: [location.longitude, location.latitude],
      zoom: INITIAL_ZOOM,
      duration: 0,
    });
  }, [location]);

  // 設定画面から戻った際に位置情報を再取得し、地図を現在地に移動する
  const appStateRef = useRef(AppState.currentState);
  useEffect(() => {
    if (permissionStatus !== PermissionStatus.DENIED) return;

    const subscription = AppState.addEventListener('change', async nextAppState => {
      if (
        (appStateRef.current === 'background' || appStateRef.current === 'inactive') &&
        nextAppState === 'active'
      ) {
        const coords = await refreshLocation();
        if (coords) {
          cameraRef.current?.flyTo({
            center: [coords.longitude, coords.latitude],
            zoom: INITIAL_ZOOM,
            duration: 500,
          });
        }
      }
      appStateRef.current = nextAppState;
    });

    return () => subscription.remove();
  }, [permissionStatus, refreshLocation]);

  // 処理済みの focusSpotId。displaySpots は再取得のたびに参照が変わるので、
  // これが無いと × で消した名前とボトムシートが勝手に復活する。
  // 「変化したら実行」ではなく「まだ処理していなければ実行」にしているのは、
  // 飛んできた直後はスポットの読み込みが終わっておらず find が空振りするため
  const handledFocusSpotIdRef = useRef<string | null>(null);

  useEffect(() => {
    const focusSpotId = route.params?.focusSpotId;
    if (!focusSpotId) {
      handledFocusSpotIdRef.current = null;
      return;
    }
    if (handledFocusSpotIdRef.current === focusSpotId) return;

    const spot = displaySpots.find(s => s.id === focusSpotId);
    if (!spot) return; // まだ読めていない。次の displaySpots 更新で拾う

    handledFocusSpotIdRef.current = focusSpotId;

    cameraRef.current?.flyTo({
      center: [spot.lng, spot.lat],
      zoom: FOCUS_ZOOM,
      duration: 500,
    });

    setSelectedSpotId(focusSpotId);
    setSearchLabel(spot.name);
    setActiveRegion(null);
    setRegionSheetOpen(false);
    setNearbyOpen(false);
  }, [route.params?.focusSpotId, displaySpots]);

  // 検索の場所の行・エンターから来た地域（Issue #311）。参照が変わるたびに1回だけ寄せる。
  // 範囲は検索画面で計算済みなので、focusSpotId と違って寺社の読み込みを待たない。
  // 読み込み直しで寄せ直すと、利用者が動かした地図が戻される
  const handledFocusRegionRef = useRef<FocusRegion | null>(null);
  // 一覧の高さを測ってから、その分だけ下を空けて寄せ直す地域（1つの地域で1回だけ）
  const refitRegionRef = useRef<FocusRegion | null>(null);

  useEffect(() => {
    const focusRegion = route.params?.focusRegion;
    if (focusRegion) {
      if (handledFocusRegionRef.current === focusRegion) return;
      handledFocusRegionRef.current = focusRegion;

      setSelectedSpotId(null);
      setSearchLabel(focusRegion.label);
      setActiveRegion(focusRegion);
      setRegionSheetOpen(true);
      setNearbyOpen(false);

      const [west, south, east, north] = focusRegion.bounds;
      // 1件だけだと矩形が潰れるので、fitBounds ではなく寄せる
      if (west === east && south === north) {
        refitRegionRef.current = null;
        cameraRef.current?.flyTo({ center: [west, south], zoom: FOCUS_ZOOM, duration: 600 });
      } else {
        refitRegionRef.current = focusRegion;
        cameraRef.current?.fitBounds(focusRegion.bounds, {
          padding: REGION_PADDING,
          duration: 600,
        });
      }
      return;
    }

    if (!handledFocusRegionRef.current) return;
    handledFocusRegionRef.current = null;
    // 寺社の focusSpotId があれば、その処理が地域を消して名前を入れる。
    // ここで文字を消すと、同じ描画で入った寺社の名前が消える
    if (route.params?.focusSpotId) return;
    // 記録の完了画面の「地図に戻る」は params なしで来る。地域は消すが、
    // 寺社を選んでいれば、そのシートと名前は残す（シートだけ開いて検索バーが空にならないように）
    refitRegionRef.current = null;
    setActiveRegion(null);
    setRegionSheetOpen(false);
    if (!selectedSpotId) setSearchLabel(null);
  }, [route.params?.focusRegion, route.params?.focusSpotId, selectedSpotId]);

  // 一覧が REGION_PADDING.bottom より高ければ、一覧の高さのぶん下を空けて寄せ直す。
  // 最初の fitBounds は一覧の高さが分かる前に打つので、ここで1回だけ直す
  const handleRegionSheetLayout = useCallback((height: number) => {
    const region = refitRegionRef.current;
    if (!region) return;
    refitRegionRef.current = null;
    const bottom = height + spacing.lg;
    if (bottom <= REGION_PADDING.bottom) return;
    cameraRef.current?.fitBounds(region.bounds, {
      padding: { ...REGION_PADDING, bottom },
      duration: 600,
    });
  }, []);

  // フィルタを掛けたら、残ったピンが見える位置までカメラを寄せる。
  // 寄せないと、保存したスポットが今いる場所から遠いときに
  // 「絞ったら何も出てこなくなった」ように見える
  const appliedFilterRef = useRef<FilterMode>('all');
  useEffect(() => {
    if (filterMode === appliedFilterRef.current) return;
    if (filterMode === 'all') {
      appliedFilterRef.current = 'all';
      return;
    }
    if (displaySpots.length === 0) return; // 0件。空表示に任せる

    appliedFilterRef.current = filterMode;
    const lats = displaySpots.map(s => s.lat);
    const lngs = displaySpots.map(s => s.lng);

    // 1件だけだと矩形が潰れるので、fitBounds ではなく寄せる
    if (displaySpots.length === 1) {
      cameraRef.current?.flyTo({ center: [lngs[0], lats[0]], zoom: FOCUS_ZOOM, duration: 600 });
      return;
    }
    cameraRef.current?.fitBounds(
      [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      { padding: { top: 140, right: 60, bottom: 200, left: 60 }, duration: 600 }
    );
  }, [filterMode, displaySpots]);

  // 絞り込みで地図から消えたスポットのシートは閉じる。
  // 開いたままだと地図に無いスポットの詳細が出続け、0件のときは
  // 空表示とも重なる（どちらも検索行の直下にいる）
  useEffect(() => {
    if (!selectedSpotId) return;
    if (displaySpots.some(s => s.id === selectedSpotId)) return;
    setSelectedSpotId(null);
    setSearchLabel(null);
  }, [selectedSpotId, displaySpots]);

  useEffect(() => {
    const focusPrefecture = route.params?.focusPrefecture;
    if (!focusPrefecture) {
      setPrefectureSpots([]);
      return;
    }

    (async () => {
      const data = await fetchSpotsByPrefecture(focusPrefecture);
      setPrefectureSpots(data);

      if (data.length === 0) return;
      const lats = data.map(s => s.lat);
      const lngs = data.map(s => s.lng);
      cameraRef.current?.fitBounds(
        [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
        { padding: { top: 100, right: 50, bottom: 50, left: 50 }, duration: 600 }
      );
    })();
  }, [route.params?.focusPrefecture]);

  const navigateToRecord = (spotId?: string) => {
    const parent = navigation.getParent();
    if (parent) {
      setAwaitingStampsRefresh(true);
      sawStampsFetchRef.current = false;
      parent.navigate('Record', { spotId, origin: 'map' });
    }
  };

  // ログインを聞いたきっかけ（D-7）。「行きたい」からなら、ログインのあと記録の画面へ行かない
  const pendingAfterLoginRef = useRef<PendingAfterLogin | null>(null);
  // ログインのあと行きたいに入れる寺社。そのユーザーの行きたいを読み終えてから入れる
  const [pendingWishSpotId, setPendingWishSpotId] = useState<string | null>(null);
  // 「行きたい」から新しく登録した人だけ、ログインの窓を開いたまま案内まで進める（Issue #396）
  const [afterLogin, setAfterLogin] = useState<AfterLogin | null>(null);

  const askLogin = (pending: PendingAfterLogin) => {
    pendingAfterLoginRef.current = pending;
    setShowLoginModal(true);
  };

  const startRecord = (spotId?: string) => {
    if (isAuthenticated) navigateToRecord(spotId);
    else askLogin({ kind: 'record', spotId });
  };

  const handleFABPress = () => {
    // ✕ で畳んだカードは＋の中にある。押すと記録へ進まずカードに戻す（試作どおり。D-4）
    if (cardWanted && cardDismissed) {
      setCardDismissed(false);
      return;
    }
    startRecord();
  };

  const handleLoginSuccess = (user: User) => {
    const pending = pendingAfterLoginRef.current;
    pendingAfterLoginRef.current = null;
    if (pending?.kind === 'wish') {
      setPendingWishSpotId(pending.spotId);
      if (isNewAccount(user)) setAfterLogin('saving-wish');
      else setShowLoginModal(false);
      return;
    }
    setShowLoginModal(false);
    navigateToRecord(pending?.spotId);
  };

  const handleLoginClose = () => {
    setShowLoginModal(false);
    setAfterLogin(null);
    pendingAfterLoginRef.current = null;
  };

  const handleGuideRecord = () => {
    handleLoginClose();
    navigateToRecord();
  };

  // 早く入れると、あとから届いた取得の結果で入れた印が消える。読み終えてから 1 回だけ（D-7・D-9）
  useEffect(() => {
    if (!pendingWishSpotId || !isAuthenticated || isWishlistLoading) return;
    setPendingWishSpotId(null);
    (async () => {
      if (!wishlistSpotIds.has(pendingWishSpotId)) await toggleWishlist(pendingWishSpotId);
      // 入れ終わってから案内を出す。待つ間に閉じた人には出さない（#396 D-4）
      setAfterLogin(step => (step === 'saving-wish' ? 'guide' : step));
    })();
  }, [pendingWishSpotId, isAuthenticated, isWishlistLoading, wishlistSpotIds, toggleWishlist]);

  // ピンを押したときも、地域の一覧の行を押したときもここ。一覧は閉じ、地域のピンは残す
  const handleSpotPress = useCallback(
    (spotId: string) => {
      setSelectedSpotId(spotId);
      setRegionSheetOpen(false);
      setNearbyOpen(false);

      const spot = displaySpots.find(s => s.id === spotId);
      if (spot) {
        setSearchLabel(spot.name);
        cameraRef.current?.easeTo({ center: [spot.lng, spot.lat], duration: 300 });
      }
    },
    [displaySpots]
  );

  const handleClusterPress = useCallback((center: [number, number], expansionZoom: number) => {
    cameraRef.current?.flyTo({ center, zoom: expansionZoom, duration: 400 });
  }, []);

  // スポットをタップした場合も Map まで伝播してくる。feature が付いていたら
  // ソース側で処理済みなので、ボトムシートを閉じない
  const handleMapPress = useCallback(
    (event: NativeSyntheticEvent<PressEventWithFeatures> | NativeSyntheticEvent<PressEvent>) => {
      const features = (event.nativeEvent as Partial<PressEventWithFeatures>).features;
      if (features && features.length > 0) return;
      setSelectedSpotId(null);
      setNearbyOpen(false);
    },
    []
  );

  const handleBottomSheetDismiss = useCallback(() => {
    setSelectedSpotId(null);
  }, []);

  const handleSearchClear = useCallback(() => {
    setSearchLabel(null);
    setSelectedSpotId(null);
    setActiveRegion(null);
    setRegionSheetOpen(false);
    refitRegionRef.current = null;
  }, []);

  const handleBottomSheetRecord = (spotId: string) => startRecord(spotId);

  const handleWishlistToggle = useCallback(
    (spotId: string) => {
      if (!isAuthenticated) {
        pendingAfterLoginRef.current = { kind: 'wish', spotId };
        setShowLoginModal(true);
        return;
      }
      toggleWishlist(spotId);
    },
    [isAuthenticated, toggleWishlist]
  );

  const handleFilterPress = () => {
    setShowFilter(!showFilter);
  };

  const handleFilterSelect = (mode: FilterMode) => {
    setFilterMode(mode);
    setShowFilter(false);
  };

  return (
    <View style={styles.container} testID="map-screen">
      <View style={[styles.searchRow, { top: searchRowTop }]}>
        <View style={styles.searchBarWrapper}>
          <SearchBar
            variant="floating"
            editable={false}
            value={searchLabel ?? undefined}
            showClearButton={searchLabel !== null}
            onClear={handleSearchClear}
            onPress={() => navigation.navigate('Search')}
          />
        </View>
        {isAuthenticated && (
          <TouchableOpacity
            style={[styles.filterButton, filterMode !== 'all' && styles.filterButtonActive]}
            onPress={handleFilterPress}
            activeOpacity={0.7}
            testID="filter-button"
          >
            <MaterialIcons
              name="filter-list"
              size={24}
              color={filterMode !== 'all' ? colors.primary[500] : colors.gray[600]}
            />
          </TouchableOpacity>
        )}
      </View>

      {filterMounted && (
        <Pressable
          style={styles.filterOverlay}
          onPress={() => setShowFilter(false)}
          testID="filter-overlay"
        >
          <Animated.View
            style={[
              styles.filterDropdown,
              {
                top: searchRowTop + 52,
                opacity: filterAnim,
                // ボタンから降りてくるように、少し上から・少し小さく入る
                transform: [
                  {
                    translateY: filterAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-8, 0],
                    }),
                  },
                  {
                    scale: filterAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.96, 1],
                    }),
                  },
                ],
              },
            ]}
            testID="filter-dropdown"
          >
            <TouchableOpacity
              style={[styles.filterOption, filterMode === 'all' && styles.filterOptionActive]}
              onPress={() => handleFilterSelect('all')}
              accessibilityRole="button"
              accessibilityState={{ selected: filterMode === 'all' }}
              testID="filter-option-all"
            >
              <Text
                style={[
                  styles.filterOptionText,
                  filterMode === 'all' && styles.filterOptionTextActive,
                ]}
              >
                すべて表示
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterOption, filterMode === 'wishlist' && styles.filterOptionActive]}
              onPress={() => handleFilterSelect('wishlist')}
              accessibilityRole="button"
              accessibilityState={{ selected: filterMode === 'wishlist' }}
              testID="filter-option-wishlist"
            >
              <Text
                style={[
                  styles.filterOptionText,
                  filterMode === 'wishlist' && styles.filterOptionTextActive,
                ]}
              >
                {/* ピン着色用に既に取っている ID の Set を使う。
                    件数表示のために詳細付きの JOIN クエリを再取得しない */}
                {wishlistSpotIds.size > 0 ? `行きたい (${wishlistSpotIds.size})` : '行きたい'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterOption, filterMode === 'visited' && styles.filterOptionActive]}
              onPress={() => handleFilterSelect('visited')}
              accessibilityRole="button"
              accessibilityState={{ selected: filterMode === 'visited' }}
              testID="filter-option-visited"
            >
              <Text
                style={[
                  styles.filterOptionText,
                  filterMode === 'visited' && styles.filterOptionTextActive,
                ]}
              >
                訪問済みのみ
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </Pressable>
      )}

      {/* 絞り込んだ結果が0件。真っ白な地図だけ出すと壊れて見える */}
      {filterMode !== 'all' && displaySpots.length === 0 && (
        <View
          style={[styles.filterEmpty, { top: locationBannerTop }]}
          pointerEvents="none"
          testID="map-filter-empty"
        >
          <MaterialIcons
            name={filterMode === 'wishlist' ? 'bookmark-border' : 'place'}
            size={20}
            color={colors.gray[400]}
          />
          <Text style={styles.filterEmptyText}>
            {filterMode === 'wishlist'
              ? 'まだ「行きたい」がありません。ピンをタップして保存できます'
              : 'まだ訪問した記録がありません'}
          </Text>
        </View>
      )}

      <Map
        style={styles.map}
        mapStyle={MAP_STYLE}
        testID="map-view"
        onPress={handleMapPress}
        logo={false}
        compass={false}
        attributionPosition={
          showFirstStampCard && cardHeight !== null
            ? { bottom: spacing.lg + cardHeight + spacing.sm, left: ATTRIBUTION_POSITION.left }
            : ATTRIBUTION_POSITION
        }
      >
        <Camera
          ref={cameraRef}
          initialViewState={
            location
              ? { center: [location.longitude, location.latitude], zoom: INITIAL_ZOOM }
              : { center: FALLBACK_CENTER, zoom: FALLBACK_ZOOM }
          }
        />

        <CurrentLocationLayer coords={location} />

        <SpotMapLayers
          clustered={clustered}
          pinned={pinned}
          onPressSpot={handleSpotPress}
          onPressCluster={handleClusterPress}
        />
      </Map>

      {permissionStatus === PermissionStatus.DENIED && (
        <TouchableOpacity
          style={[styles.locationOffBanner, { top: locationBannerTop }]}
          onPress={() => navigation.navigate('Error', { type: 'location' })}
          activeOpacity={0.8}
          testID="location-off-banner"
        >
          <MaterialIcons name="location-off" size={18} color={colors.primary[600]} />
          <Text style={styles.locationOffBannerText}>位置情報がオフです。タップして設定</Text>
        </TouchableOpacity>
      )}

      {fabMounted && (
        <Animated.View
          style={[
            styles.fabContainer,
            {
              opacity: fabAnim,
              transform: [
                {
                  scale: fabAnim.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }),
                },
              ],
            },
          ]}
          pointerEvents="box-none"
        >
          <FABButton onPress={handleFABPress} />
        </Animated.View>
      )}

      {showRegionSheet && (
        <RegionSpotSheet
          label={activeRegion.label}
          spots={regionSpots}
          origin={permissionStatus === PermissionStatus.GRANTED ? location : null}
          reduceMotion={reduceMotion}
          onSelectSpot={handleSpotPress}
          onLayout={handleRegionSheetLayout}
        />
      )}

      {/* 開いてもカメラは動かさない（D-6） */}
      {nearbyOpen && !showRegionSheet && (
        <RegionSpotSheet
          variant="nearby"
          spots={nearby.map(n => n.spot)}
          origin={origin}
          reduceMotion={reduceMotion}
          onSelectSpot={handleSpotPress}
        />
      )}

      {showFirstStampCard && (
        <FirstStampCard
          prefecture={firstStampPrefecture}
          showNearby={nearby.length > 0}
          reduceMotion={reduceMotion}
          needsLogin={!isAuthenticated}
          onShoot={() => startRecord()}
          onNearby={() => setNearbyOpen(true)}
          onDismiss={() => setCardDismissed(true)}
          onHeightChange={setCardHeight}
        />
      )}

      <SpotBottomSheet
        spotId={selectedSpotId}
        visitedSpotIds={visitedSpotIds}
        onDismiss={handleBottomSheetDismiss}
        onRecord={handleBottomSheetRecord}
        wishlistSpotIds={wishlistSpotIds}
        onWishlistToggle={handleWishlistToggle}
        visitedReady={!isVisitedLoading}
      />

      <LoginPromptModal
        visible={showLoginModal}
        onClose={handleLoginClose}
        onLoginSuccess={handleLoginSuccess}
        afterLogin={afterLogin}
        onRecord={handleGuideRecord}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  searchRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  searchBarWrapper: {
    flex: 1,
  },
  filterButton: {
    width: 44,
    height: 44,
    borderRadius: borderRadius.lg,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    // 地図に重ねる白い要素は検索バーと同じ強さで浮かせる。shadows.sm は
    // 地図の地の色(#F2F3F0)の上では沈み込みが 3.5% しかなく、輪郭が出ない
    ...shadows.md,
  },
  filterButtonActive: {
    borderWidth: 2,
    borderColor: colors.primary[500],
  },
  filterOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 15,
  },
  filterDropdown: {
    position: 'absolute',
    right: spacing.lg,
    backgroundColor: colors.white,
    borderRadius: borderRadius.lg,
    ...shadows.md,
    overflow: 'hidden',
  },
  filterOption: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  filterOptionActive: {
    backgroundColor: colors.primary[50],
  },
  filterOptionText: {
    ...typography.body,
    color: colors.gray[700],
  },
  filterOptionTextActive: {
    color: colors.primary[500],
    fontWeight: '600',
  },
  map: {
    flex: 1,
  },
  filterEmpty: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    zIndex: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
    backgroundColor: colors.white,
    ...shadows.md,
  },
  filterEmptyText: {
    ...typography.bodySmall,
    color: colors.gray[600],
    flex: 1,
  },
  locationOffBanner: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.primary[50],
    borderBottomWidth: 1,
    borderBottomColor: colors.primary[200],
  },
  locationOffBannerText: {
    ...typography.body,
    color: colors.primary[600],
    fontSize: 13,
  },
  fabContainer: {
    position: 'absolute',
    bottom: 20,
    right: 20,
  },
});
