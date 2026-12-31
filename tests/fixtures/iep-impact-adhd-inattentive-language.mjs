// School-age, ADHD inattentive + language disorder with NO communication need
// ticked. Exercises: inattentive-only ADHD line (first half, school-age ending
// without time management), the full Language line (no Communication line to
// lean on), and the two sitting in one letter ("following multi-step directions"
// beside "understanding spoken directions": different causes, both true).
export default {
  name: 'iep-impact-adhd-inattentive-language',
  describe: 'ADHD inattentive + language disorder, school-age, no communication need: full Language line',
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
    S.comorbid.add('adhd_inattentive');
    S.comorbid.add('language_disorder');
    S.needsSocial.add('perspective');
    S.schoolPlacement = 'genEdSupport';
    S.schoolDoc = 'iep_needed';
  },
};
