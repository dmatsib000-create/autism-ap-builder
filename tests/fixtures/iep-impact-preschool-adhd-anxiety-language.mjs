// Preschool wording: ADHD hyperactive-impulsive (second half only, early-learning
// closing), anxiety (separation / group examples), language disorder WITH a
// communication need (short "in addition to" form, early literacy), and a
// chronic feeding disorder with only the medical domain ticked (nurse sentence,
// "snack and mealtimes", "other children").
export default {
  name: 'iep-impact-preschool-adhd-anxiety-language',
  describe: 'Preschool: ADHD hyperactive-impulsive, anxiety, language disorder + communication need, PFD chronic (medical domain)',
  outputs: ['iep'],
  apply(S) {
    S.ageGroup = 'preschool';
    S.pronouns = 'he';
    S.langLevel = 'simpleSentence';
    S.diagStatus = 'confirmed';
    S.asdLevelSC = '1';
    S.asdLevelRRB = '1';
    ['a1', 'a2', 'a3'].forEach(k => S.criteriaA.add(k));
    ['b1', 'b3'].forEach(k => S.criteriaB.add(k));
    S.criteriaC = true;
    S.criteriaD = true;
    S.criteriaE = true;
    S.comorbid.add('adhd_hyperactive');
    S.comorbid.add('anxiety');
    S.comorbid.add('language_disorder');
    S.comorbid.add('pfd_chronic');
    S.pfdDomains.add('medical');
    S.needsComm.add('expressive');
    S.schoolPlacement = 'genEdSupport';
    S.schoolDoc = 'iep_needed';
  },
};
