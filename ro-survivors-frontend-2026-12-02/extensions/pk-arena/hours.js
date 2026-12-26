// The opening hours of the public rooms in words. See pkHours() in protocol.js.
export const clockText = minute => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const untilText = ({ until }) => clockText(until || 1440);
// Nothing when the rooms are open all day, or when the service is from before there were hours.
export const hoursText = hours => !hours || hours.left === null ? "公開場和填房號的場都全天開放。"
  : `公開場每天 ${clockText(hours.from)}–${untilText(hours)} 開放（台灣時間），時間到了仍可打到自己離開為止。填房號的場全天開放。`;
export const closingText = hours => !hours || hours.left === null ? "" : `，開放到 ${untilText(hours)}`;
// "今晚 20:30": when the rooms open next. from is a time of the day in Taiwan, like the hours.
export function nextOpening({ from, left }) {
  const today = left <= from * 60000, evening = from >= 1080;
  return `${today ? evening ? "今晚" : "今天" : evening ? "明晚" : "明天"} ${clockText(from)}`;
}
