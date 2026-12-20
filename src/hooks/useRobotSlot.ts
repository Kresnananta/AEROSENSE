import { useEffect, useState } from "react";

const eventName = "aerosense:robot-slot";
export const ROBOT_SLOTS = ["robot-1", "robot-2", "robot-3"];
export function robotSlot(userId?: string) {
  if (!userId) return ROBOT_SLOTS[0];
  try {
    const slot = localStorage.getItem("aerosense.robot-slot." + userId);
    return ROBOT_SLOTS.includes(slot || "") ? slot! : ROBOT_SLOTS[0];
  } catch {
    return ROBOT_SLOTS[0];
  }
}
export function useRobotSlot(userId?: string) {
  const [slot, setSlot] = useState(() => robotSlot(userId));
  useEffect(() => {
    const key = userId ? "aerosense.robot-slot." + userId : null;
    const sync = () => setSlot(robotSlot(userId));
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === key) sync();
    };
    sync();
    window.addEventListener(eventName, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(eventName, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, [userId]);
  return [
    slot,
    (value: string) => {
      if (!userId || !ROBOT_SLOTS.includes(value)) return;
      try {
        localStorage.setItem("aerosense.robot-slot." + userId, value);
      } catch {

      }
      setSlot(value);
      window.dispatchEvent(new Event(eventName));
    },
  ] as const;
}
