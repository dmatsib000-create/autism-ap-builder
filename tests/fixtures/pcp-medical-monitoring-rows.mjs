// Primary care list: the "medical causes to watch" rows (council and attending, 2026-12-07).
// An adolescent with confirmed autism, intellectual disability, single-word speech,
// self-injury, pica, a feeding flag and an antipsychotic, handed back to primary care.
// Every new row prints here, each on its own selection:
//   antipsychotic (the antipsychotic box), painSource (little or no speech), cycle
//   (the "Patient menstruates" box), diet (feeding flag), pica (pica),
//   seizures (intellectual disability specifier, no neurology or EEG referral), hearing
//   (school age or older, delayed language, no audiology referral).
// None of them prints for a child with autism alone; unit cases cover the gating.
export default {
  name: 'pcp-medical-monitoring-rows',
  describe: 'Adolescent, confirmed ASD with ID, single words, self-injury, pica, feeding flag, antipsychotic: all monitoring rows',
  outputs: ['note', 'pcp'],
  apply(S) {
    S.visitType = 'followup';
    S.ageGroup = 'adolescent';
    S.pronouns = 'she';
    S.diagStatus = 'confirmed';
    S.asdLevelSC = '3';
    S.asdLevelRRB = '3';
    S.langLevel = 'singleWord';
    S.specifiers.add('withID');
    S.needsBehavior.add('sib');
    S.needsBehavior.add('pica');
    S.feeding = true;
    S.antipsychoticRx = true;
    S.menstruates = true;
    S.dbpFollowUp = 'pcp';
  },
};
