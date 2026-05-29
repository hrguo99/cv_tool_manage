import { useEffect, useRef } from "react";
import { usePlatformData } from "./usePlatformData.js";

const DEFAULT_POLL_INTERVAL = 30000; // 30 seconds

export function useBackendPolling(intervalMs = DEFAULT_POLL_INTERVAL) {
  const { reloadBatches, reloadAssets } = usePlatformData();
  const intervalRef = useRef(null);
  const isActiveRef = useRef(false);

  useEffect(() => {
    isActiveRef.current = true;
    intervalRef.current = setInterval(() => {
      if (isActiveRef.current) {
        reloadBatches();
        reloadAssets();
      }
    }, intervalMs);

    return () => {
      isActiveRef.current = false;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [intervalMs, reloadBatches, reloadAssets]);
}