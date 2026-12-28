// Adolescent variants: ARFID alone in a teenager (adds "not related to concerns
// about weight or body shape") with a SUSPECTED feeding disorder alongside,
// sleep disorder (teen "morning classes" clause), chronic feeding disorder is
// absent so no domain sentence, and a language disorder in a student using
// single words with a communication need (the form with no "written expression").
export default {
  name: 'iep-impact-teen-arfid-minimally-verbal',
  describe: 'Adolescent: ARFID + suspected PFD, sleep disorder, language disorder in a single-word communicator',
  outputs: ['iep'],
  apply(S) {
    S.ageGroup = 'adolescent';
    S.pronouns = 'she';
    S.langLevel = 'singleWord';
    S.diagStatus = 'confirmed';
    S.asdLevelSC = '3';
    S.asdLevelRRB = '2';
    ['a1', 'a2', 'a3'].forEach(k => S.criteriaA.add(k));
    ['b1', 'b3'].forEach(k => S.criteriaB.add(k));
    S.criteriaC = true;
    S.criteriaD = true;
    S.criteriaE = true;
    S.comorbid.add('arfid');
    S.comorbid.add('pfd_suspected');
    S.comorbid.add('sleep_disorder');
    S.comorbid.add('language_disorder');
    S.needsComm.add('expressive');
    S.schoolPlacement = 'selfContained';
    S.schoolDoc = 'iep';
  },
};
