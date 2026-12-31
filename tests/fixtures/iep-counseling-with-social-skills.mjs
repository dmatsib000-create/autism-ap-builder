// Confirmed ASD with anxiety, school counseling AND school social skills instruction both
// requested. The only golden where the counseling paragraph's social goal keeps its second
// half ("reinforcing goals targeted in specialized social skills instruction"), which prints
// only when the service it names is requested and the letter has a social basis.
export default {
  name: 'iep-counseling-with-social-skills',
  describe: 'Confirmed ASD + anxiety, counseling and social skills services: counseling goal names the social skills service',
  outputs: ['iep'],
  apply(S) {
    S.ageGroup = 'schoolAge';
    S.pronouns = 'she';
    S.langLevel = 'conversational';
    S.diagStatus = 'confirmed';
    S.asdLevelSC = '1';
    S.asdLevelRRB = '1';
    ['a1', 'a2', 'a3'].forEach(k => S.criteriaA.add(k));
    ['b2', 'b3'].forEach(k => S.criteriaB.add(k));
    S.criteriaC = true;
    S.criteriaD = true;
    S.criteriaE = true;
    S.comorbid.add('anxiety');
    S.needsSocial.add('peer');
    S.schoolSvc.add('counseling');
    S.schoolSvc.add('social_skills_school');
    S.schoolPlacement = 'genEdSupport';
    S.schoolDoc = 'iep_needed';
  },
};
