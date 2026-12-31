// Status wording. Suspected ADHD ("suspected and has not been confirmed", no
// presentation split), suspected feeding disorder (asserts no impact; gets the
// "evaluation pending" accommodation, not the confirmed one), and a HISTORY of
// catatonia (a watch-and-report line, not an impact claim; label carries no ICD
// code). Trauma is ticked WITHOUT the per-letter opt-in, and a positive
// depression safety screen is recorded: neither may reach the letter beyond the
// depression diagnosis itself.
export default {
  name: 'iep-impact-suspected-and-history',
  describe: 'Suspected ADHD + suspected PFD + catatonia history + depression; trauma not opted in stays out',
  outputs: ['iep'],
  apply(S) {
    S.ageGroup = 'schoolAge';
    S.pronouns = 'she';
    S.langLevel = 'conversational';
    S.diagStatus = 'confirmed';
    S.asdLevelSC = '1';
    S.asdLevelRRB = '1';
    ['a1', 'a2', 'a3'].forEach(k => S.criteriaA.add(k));
    ['b1', 'b3'].forEach(k => S.criteriaB.add(k));
    S.criteriaC = true;
    S.criteriaD = true;
    S.criteriaE = true;
    S.comorbid.add('adhd_suspected');
    S.comorbid.add('pfd_suspected');
    S.comorbid.add('catatonia_history');
    S.comorbid.add('depression');
    S.depressionSafety = 'positive';
    S.comorbid.add('trauma');
    S.needsSocial.add('perspective');
    S.schoolPlacement = 'genEdSupport';
    S.schoolDoc = 'iep_needed';
  },
};
