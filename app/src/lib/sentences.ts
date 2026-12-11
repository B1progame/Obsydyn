// One short sentence a day on the Home screen. Written for Obsydyn, so nobody is quoted.
export const SENTENCES = [
  'Small steps still win the game.',
  'You have beaten every bad day so far.',
  'Take your time. The best worlds are explored slowly.',
  'Every expert once pressed the wrong button.',
  'Rest is part of the run.',
  'Today is a good day to try the hard level.',
  'Progress is progress, even one save point at a time.',
  'Be proud of how far you have come.',
  'A lost round is a lesson with a restart button.',
  'Do one thing today your future self will thank you for.',
  'Courage is pressing Start again.',
  'You do not need to be perfect to begin.',
  'Good things grow quietly.',
  'Play for the joy of it.',
  'The next try may be the one.',
  'Kindness is always in season.',
  'Breathe. Then go on.',
  'You are stronger than the boss fight in front of you.',
  'Finish something small today.',
  'Curiosity opens every locked door sooner or later.',
  'Your pace is the right pace.',
  'Great stories have hard chapters.',
  'Make room for a little wonder today.',
  'Practice looks boring until it looks like talent.',
  'Friends make every level better.',
  'Let today be lighter than yesterday.',
  'Nobody starts at level one hundred.',
  'What you repeat, you become.',
  'Leave the day better than you found it.',
  'It is fine to pause. The story waits for you.',
  'The path shows itself while you walk.',
  'Believe in the long game.',
  'Try once more, a little differently.',
  'Your best moments are still unplayed.',
  'A calm mind has the best aim.',
  'Start before you feel ready.',
]
let turn = 0
/** The sentence for today, or another one at every start of the app. */
export function sentence(mode: string, now = new Date()) {
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000)
  if (mode === 'start') { if (!turn) turn = 1 + Math.floor(Math.random() * SENTENCES.length); return SENTENCES[turn - 1] }
  // 7 and 36 share no factor: all of them come round before one repeats
  return SENTENCES[(day * 7) % SENTENCES.length]
}
