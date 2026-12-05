/** Language-neutral content banks for the quiz mini-games. */

/** Code snippets with exactly one buggy line (index `bug`). */
export const SNIPPETS = [
  { lines: ['function sum(a, b) {', '  const total = a - b;', '  return total;', '}'], bug: 1 },
  {
    lines: [
      'const items = [1, 2, 3];',
      'for (let i = 0; i <= items.length; i++) {',
      '  print(items[i]);',
      '}',
    ],
    bug: 1,
  },
  { lines: ['function isEven(n) {', '  return n % 2 === 1;', '}', 'isEven(4);'], bug: 1 },
  {
    lines: ['const user = { name: "Ada" };', 'user.name = "Lin";', 'const name = user.nme;', 'greet(name);'],
    bug: 2,
  },
  { lines: ['let count = 0;', 'function add() {', '  count = count + "1";', '}'], bug: 2 },
  {
    lines: [
      'function max(list) {',
      '  let best = list[0];',
      '  for (const x of list) if (x < best) best = x;',
      '  return best;',
    ],
    bug: 2,
  },
  { lines: ['const price = 100;', 'const tax = 0.2;', 'const total = price * tax;', 'pay(total);'], bug: 2 },
  { lines: ['if (balance > 0) {', '  withdraw(amount);', '}', 'if (amount > balance) deny();'], bug: 1 },
  {
    lines: ['const names = ["a", "b"];', 'names.push("c");', 'print(names.lenght);', 'save(names);'],
    bug: 2,
  },
  { lines: ['async function load() {', '  const data = fetchData();', '  return data.items;', '}'], bug: 1 },
  { lines: ['function avg(a, b) {', '  return a + b / 2;', '}', 'avg(4, 6);'], bug: 1 },
  {
    lines: ['const days = 7;', 'const hours = days * 60;', 'const minutes = hours * 60;', 'log(minutes);'],
    bug: 1,
  },
  { lines: ['let i = 10;', 'while (i > 0) {', '  i = i + 1;', '}'], bug: 2 },
  {
    lines: ['const a = [3, 1, 2];', 'a.sort();', 'const first = a[1];', 'print(first); // smallest'],
    bug: 2,
  },
  { lines: ['function greet(name) {', '  return "Hi " + Name;', '}', 'greet("Mia");'], bug: 1 },
  {
    lines: [
      'const discount = 0.1;',
      'const price = 50;',
      'const final = price - price * discount;',
      'charge(price);',
    ],
    bug: 3,
  },
];

/** Diseases and their symptoms (keys are translated in `work:diagnosis`). */
export const DISEASES = [
  { key: 'flu', symptoms: ['fever', 'cough', 'fatigue'] },
  { key: 'cold', symptoms: ['sneezing', 'runny_nose', 'sore_throat'] },
  { key: 'food_poisoning', symptoms: ['nausea', 'stomach_ache', 'fever'] },
  { key: 'migraine', symptoms: ['headache', 'light_sensitivity', 'nausea'] },
  { key: 'allergy', symptoms: ['sneezing', 'itchy_eyes', 'rash'] },
  { key: 'fracture', symptoms: ['swelling', 'pain', 'bruise'] },
  { key: 'sunburn', symptoms: ['red_skin', 'pain', 'heat'] },
  { key: 'insomnia', symptoms: ['fatigue', 'headache', 'irritability'] },
  { key: 'chickenpox', symptoms: ['rash', 'fever', 'itching'] },
  { key: 'dehydration', symptoms: ['dizziness', 'dry_mouth', 'fatigue'] },
];

export const SYMPTOM_EMOJI = Object.freeze({
  fever: '🌡️',
  cough: '😷',
  fatigue: '😴',
  sneezing: '🤧',
  runny_nose: '💧',
  sore_throat: '🗣️',
  nausea: '🤢',
  stomach_ache: '🤕',
  headache: '🤯',
  light_sensitivity: '💡',
  itchy_eyes: '👁️',
  rash: '🔴',
  swelling: '🎈',
  pain: '⚡',
  bruise: '🟣',
  red_skin: '🍅',
  heat: '🔥',
  irritability: '😤',
  itching: '🖐️',
  dizziness: '💫',
  dry_mouth: '🏜️',
});

/** Contract audit line labels (translated in `work:audit.labels`). */
export const AUDIT_LABELS = ['rent', 'salary', 'tax', 'deposit', 'fee', 'bonus', 'insurance', 'materials'];
