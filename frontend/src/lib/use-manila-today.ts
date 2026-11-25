import { useEffect, useState } from "react";
import { manilaToday } from "./activity-clock";

export function useManilaToday() {
  const [today, setToday] = useState(manilaToday);
  useEffect(() => {
    const update = () => setToday(manilaToday());
    const timer = window.setInterval(update, 30_000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  return today;
}
