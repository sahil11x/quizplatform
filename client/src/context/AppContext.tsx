import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

interface AppContextValue {
  appName: string;
  appSubtitle: string;
  /** Full display string: "QuizNova by ⚡ Sahil" or "⚡ QuizNova" */
  displayName: string;
  /** Short brand string: "QuizNova" or a custom organisation name */
  brandName: string;
}

const AppContext = createContext<AppContextValue>({
  appName: '',
  appSubtitle: '',
  displayName: '⚡ QuizNova',
  brandName: '⚡ QuizNova',
});

function buildDisplay(
  appName: string,
  appSubtitle: string,
): AppContextValue {
  const trimmed = appName.trim();
  return {
    appName: trimmed,
    appSubtitle: appSubtitle.trim(),
    displayName: trimmed ? `${trimmed} by ⚡ Sahil` : '⚡ QuizNova',
    brandName: trimmed || '⚡ QuizNova',
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<AppContextValue>(buildDisplay('', ''));

  useEffect(() => {
    fetch('/api/public')
      .then((r) => r.json())
      .then(
        ({
          appName,
          appSubtitle,
        }: {
          appName: string;
          appSubtitle: string;
        }) => setValue(buildDisplay(appName, appSubtitle ?? '')),
      )
      .catch(() => {});
  }, []);

  // Keep browser tab title in sync
  useEffect(() => {
    document.title = value.displayName;
  }, [value.displayName]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  return useContext(AppContext);
}
