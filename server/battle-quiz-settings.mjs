// What an administrator can change about the question in front of the two hunts.
import { createLiveSettings } from "./live-settings.mjs";

const HOURS = 24 * 60;
export const quizLevels = Object.freeze({ off: 0, on: 1, strict: 2 });
export const quizDefaults = Object.freeze({
  level: quizLevels.on,   // on: pages from before the question pass; strict: they are asked too
  guestHunts: 2,          // a guest answers after this many hunts in a row,
  guestMinutes: 120,      // then once the last right answer is this old
  accountHunts: 3,        // a signed-in player answers after every this many hunts in a row
  breakMinutes: 120,      // a break this long ends the row
});
export const quizLimits = Object.freeze({
  level: [0, 2], guestHunts: [1, 48], guestMinutes: [30, HOURS], accountHunts: [1, 48], breakMinutes: [30, HOURS] });

export const createQuizSettings = ({ level = quizDefaults.level, ...options } = {}) => createLiveSettings({
  label: "Battle question", defaults: Object.freeze({ ...quizDefaults, level }), limits: quizLimits, ...options });
