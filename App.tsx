import { useState, useCallback } from 'react';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { RootNavigator } from '@/navigation/RootNavigator';
import type { RootStackParamList } from '@/navigation/types';
import { SplashAnimation } from '@components/animated/SplashAnimation';
import { useTsukimairiReminderSync } from '@hooks/useTsukimairiReminderSync';

/** 月参りのお知らせを押したときに画面を開くため（Issue #347） */
const navigationRef = createNavigationContainerRef<RootStackParamList>();

export default function App() {
  const [splashComplete, setSplashComplete] = useState(false);
  const [navigationReady, setNavigationReady] = useState(false);
  useTsukimairiReminderSync(navigationRef, navigationReady);

  const handleSplashComplete = useCallback(() => {
    setSplashComplete(true);
  }, []);

  return (
    <SafeAreaProvider>
      <NavigationContainer ref={navigationRef} onReady={() => setNavigationReady(true)}>
        <RootNavigator splashDone={splashComplete} />
      </NavigationContainer>
      {!splashComplete && <SplashAnimation onAnimationComplete={handleSplashComplete} />}
    </SafeAreaProvider>
  );
}
