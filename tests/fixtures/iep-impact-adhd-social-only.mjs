// The reported gap: adolescent, confirmed ASD + ADHD combined, ONLY a social need
// ticked (no behavior, no sensory). The letter named ADHD and said it contributed
// to "the educational challenges described below", but the only impact line was
// Social understanding. Exercises: ADHD combined line (adolescent wording with
// time management), grouped placement after the observed-need line.
export default {
  name: 'iep-impact-adhd-social-only',
  describe: 'Confirmed ASD + ADHD combined, adolescent, social need only: ADHD impact line prints',
  outputs: ['iep'],
  apply(S) {
    S.ageGroup = 'adolescent';
    S.pronouns = 'he';
    S.langLevel = 'conversational';
    S.diagStatus = 'confirmed';
    S.asdLevelSC = '1';
    S.asdLevelRRB = '1';
    ['a1', 'a2', 'a3'].forEach(k => S.criteriaA.add(k));
    ['b1', 'b3'].forEach(k => S.criteriaB.add(k));
    S.criteriaC = true;
    S.criteriaD = true;
    S.criteriaE = true;
    S.comorbid.add('adhd_combined');
    S.needsSocial.add('perspective');
    S.schoolPlacement = 'genEdSupport';
    S.schoolDoc = 'iep_needed';
  },
};
