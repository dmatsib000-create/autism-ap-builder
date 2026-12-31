// Five co-occurring health diagnoses in one school-age letter, to judge length:
// ACTIVE catatonia (first in the diagnosis group, same-day instruction; also
// ticked with history, so the history line is skipped), sleep disorder,
// epilepsy, ARFID together with an ACUTE feeding disorder whose feeding-skill
// domain is ticked (merged Eating line, "recent and may change", safety
// sentence), and language disorder with a communication need.
export default {
  name: 'iep-impact-health-conditions',
  describe: 'School-age: active catatonia (+history), sleep, epilepsy, ARFID + acute PFD (skill domain), language + communication need',
  outputs: ['iep'],
  apply(S) {
    S.ageGroup = 'schoolAge';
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
    S.comorbid.add('catatonia');
    S.specifiers.add('withCatatonia');
    S.comorbid.add('catatonia_history');
    S.comorbid.add('sleep_disorder');
    S.comorbid.add('epilepsy');
    S.comorbid.add('arfid');
    S.comorbid.add('pfd_acute');
    S.pfdDomains.add('skill');
    S.pfdDomains.add('medical');
    S.comorbid.add('language_disorder');
    S.needsComm.add('expressive');
    S.needsAdaptive.add('feeding_adl');
    S.schoolPlacement = 'genEdSupport';
    S.schoolDoc = 'iep';
  },
};
