import { useEffect, useState } from 'react';

export default function useSimulationClock() {
  const [timestamp, setTimestamp] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setTimestamp(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return timestamp;
}
