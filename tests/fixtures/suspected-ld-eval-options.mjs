// Confirmed ASD with a learning disorder suspected but not yet tested. Covers the list of
// evaluation options (school, UF MDTP, UF Reading Program, private) and the interim supports.
export default {
  name: 'suspected-ld-eval-options',
  describe: 'Confirmed ASD, school-age, SLD suspected pending evaluation',
  outputs: ['note'],
  apply(S) {
    S.ageGroup = 'schoolAge';
    S.pronouns = 'he';
    S.langLevel = 'conversational';
    S.diagStatus = 'confirmed';
    S.asdLevelSC = '1';
    S.asdLevelRRB = '1';
    ['a1', 'a2', 'a3'].forEach(k => S.criteriaA.add(k));
    ['b1', 'b3'].forEach(k => S.criteriaB.add(k));
    S.comorbid.add('ld_suspected');
    S.comorbidInPlan.add('ld_suspected');
    S.rtcInterval = '6 months';
  },
};
