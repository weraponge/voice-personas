/*
 * Gemini's preset voices, and the automatic choice of one for an artist.
 *
 * What is known and what is a guess:
 *   - gender: the one Google lists for the voice of this name in its voice
 *     table (docs.cloud.google.com/text-to-speech/docs/chirp3-hd, read on
 *     11 December 2026).
 *   - word: Google's one-word description of the voice.
 *   - age: Google says nothing about it. The age fit in TABLE below is an
 *     estimate from those one-word descriptions, so the app always lets the
 *     user change the voice by ear.
 */
(function () {
  'use strict';

  const F = 'female', M = 'male';

  const LIST = [
    ['Zephyr', F, 'bright'], ['Puck', M, 'upbeat'], ['Charon', M, 'informative'], ['Kore', F, 'firm'],
    ['Fenrir', M, 'excitable'], ['Leda', F, 'youthful'], ['Orus', M, 'firm'], ['Aoede', F, 'breezy'],
    ['Callirrhoe', F, 'easy-going'], ['Autonoe', F, 'bright'], ['Enceladus', M, 'breathy'], ['Iapetus', M, 'clear'],
    ['Umbriel', M, 'easy-going'], ['Algieba', M, 'smooth'], ['Despina', F, 'smooth'], ['Erinome', F, 'clear'],
    ['Algenib', M, 'gravelly'], ['Rasalgethi', M, 'informative'], ['Laomedeia', F, 'upbeat'], ['Achernar', F, 'soft'],
    ['Alnilam', M, 'firm'], ['Schedar', M, 'even'], ['Gacrux', F, 'mature'], ['Pulcherrima', F, 'forward'],
    ['Achird', M, 'friendly'], ['Zubenelgenubi', M, 'casual'], ['Vindemiatrix', F, 'gentle'], ['Sadachbia', M, 'lively'],
    ['Sadaltager', M, 'knowledgeable'], ['Sulafat', F, 'warm']
  ].map((v) => ({ name: v[0], gender: v[1], word: v[2] }));

  const STYLES = ['soft', 'warm', 'bright', 'clear', 'smooth'];
  const BANDS = ['young', 'adult', 'mature'];

  // gender -> age band -> feel of the voice -> preset
  const TABLE = {
    female: {
      young: { bright: 'Leda', warm: 'Aoede', soft: 'Achernar', clear: 'Zephyr', smooth: 'Callirrhoe' },
      adult: { bright: 'Laomedeia', warm: 'Sulafat', soft: 'Achernar', clear: 'Kore', smooth: 'Despina' },
      mature: { bright: 'Pulcherrima', warm: 'Sulafat', soft: 'Vindemiatrix', clear: 'Gacrux', smooth: 'Gacrux' }
    },
    male: {
      young: { bright: 'Puck', warm: 'Achird', soft: 'Enceladus', clear: 'Iapetus', smooth: 'Zubenelgenubi' },
      adult: { bright: 'Sadachbia', warm: 'Umbriel', soft: 'Enceladus', clear: 'Orus', smooth: 'Algieba' },
      mature: { bright: 'Sadaltager', warm: 'Schedar', soft: 'Umbriel', clear: 'Charon', smooth: 'Algenib' }
    }
  };

  const byName = (name) => LIST.find((v) => v.name === name) || null;

  /** young: under 25 · adult: 25 to 44 · mature: 45 and over. A stated age wins over the group. */
  function band(ageYears, ageGroup) {
    const n = Number(ageYears);
    if (Number.isFinite(n) && n > 0) return n < 25 ? 'young' : n < 45 ? 'adult' : 'mature';
    if (ageGroup === 'teen' || ageGroup === 'young') return 'young';
    if (ageGroup === 'mature') return 'mature';
    return 'adult';
  }

  /**
   * The preset that fits an artist.
   * @param {{gender?:string, leaning?:string, ageYears?:number, ageGroup?:string, style?:string}} who
   * @returns {{voice:string, gender:string, band:string, style:string}}
   */
  function pick(who) {
    const w = who || {};
    const gender = w.gender === 'female' || w.gender === 'male' ? w.gender
      : w.leaning === 'masculine' ? 'male' : 'female';
    const b = band(w.ageYears, w.ageGroup);
    const style = STYLES.indexOf(w.style) !== -1 ? w.style : 'warm';
    return { voice: TABLE[gender][b][style], gender: gender, band: b, style: style };
  }

  window.VA = window.VA || {};
  window.VA.voices = { list: LIST, styles: STYLES, bands: BANDS, safe: 'Zephyr', byName: byName, band: band, pick: pick };
})();
