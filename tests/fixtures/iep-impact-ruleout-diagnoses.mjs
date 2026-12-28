// Autism ruled out, with diagnoses the evaluation did document. Exercises the
// softened rule-out wording ("each of which can affect educational performance",
// "functional findings ... documented at this evaluation") and the Language line
// with its autism contrast removed, since autism is off the table.
export default {
  name: 'iep-impact-ruleout-diagnoses',
  describe: 'ASD ruled out: ADHD inattentive, anxiety, language disorder; rule-out wording softened',
  outputs: ['iep'],
  apply(S) {
    S.ageGroup = 'schoolAge';
    S.pronouns = 'he';
    S.langLevel = 'conversational';
    S.diagStatus = 'ruleOut';
    S.comorbid.add('adhd_inattentive');
    S.comorbid.add('anxiety');
    S.comorbid.add('language_disorder');
    S.needsSocial.add('perspective');
    S.schoolPlacement = 'genEd';
    S.schoolDoc = 'iep_needed';
  },
};
