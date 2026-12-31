// Four mental-health lines printing together beside a Behavior line, which is the
// case the council could not judge without seeing it rendered: ADHD (inattentive
// and hyperactive both ticked, so it reads as combined), anxiety, depression,
// OCD with the rigidity need (OCD line separates itself from sameness "described
// under Behavior"), and trauma WITH the opt-in (gated Stress response line).
export default {
  name: 'iep-impact-mental-health-adolescent',
  describe: 'Adolescent: ADHD, anxiety, depression, OCD + rigidity, trauma opted in; Behavior line also prints',
  outputs: ['iep'],
  apply(S) {
    S.ageGroup = 'adolescent';
    S.pronouns = 'they';
    S.langLevel = 'conversational';
    S.diagStatus = 'confirmed';
    S.asdLevelSC = '1';
    S.asdLevelRRB = '1';
    ['a1', 'a2', 'a3'].forEach(k => S.criteriaA.add(k));
    ['b1', 'b3'].forEach(k => S.criteriaB.add(k));
    S.criteriaC = true;
    S.criteriaD = true;
    S.criteriaE = true;
    S.criteriaB.add('b2');
    S.comorbid.add('adhd_inattentive');
    S.comorbid.add('adhd_hyperactive');
    S.comorbid.add('anxiety');
    S.comorbid.add('depression');
    S.comorbid.add('ocd');
    S.comorbid.add('trauma');
    S.traumaIncludeInIEP = true;
    S.needsBehavior.add('rigidity');
    S.needsBehavior.add('tantrums');
    S.needsSocial.add('perspective');
    S.schoolPlacement = 'genEdSupport';
    S.schoolDoc = '504';
    S.schoolSvc.add('counseling');
  },
};
