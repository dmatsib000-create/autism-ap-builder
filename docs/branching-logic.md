# Branching Logic Reference — autism-ap-builder.html

> **Living spec.** This document describes every output-shaping decision in `autism-ap-builder.html`. It is intended as a working reference for the maintainer (David) and future Claude Code sessions making changes to the app.
>
> **Last verified against commit:** `1ba952e`
> **Source file:** [`autism-ap-builder.html`](../autism-ap-builder.html) (~4,938 lines)
> **Plain-English clinician companion:** a non-technical version of this content (same 12-section structure, vignettes instead of mechanism, no code or line refs) is planned at `docs/branching-logic-for-clinicians.html`. A working draft lives at `scratch/branching-logic-for-clinicians.html` in the interim. When changes here affect user-visible behavior, the clinician doc should be updated too — see its `§12 How this document is maintained` once migrated.

---

## How to read this doc

The app generates three pieces of clinical output — an **A&P note**, an **ABA letter**, and an **IEP letter** — by passing a single state object `S` through a render pipeline. Every variation a clinician sees in those outputs traces back to a branch on `S`. This doc catalogs those branches.

**Conventions used throughout:**

- `S.foo` — a property of the state object
- `S.foo.has('bar')` — `S.foo` is a `Set`, and we're checking membership
- File:line references like `autism-ap-builder.html:1234` point to the source for verification
- Diagrams use [Mermaid](https://mermaid.js.org/) (GitHub renders them inline)
- The `// WARY:` source-comment convention (described in §11) marks code the maintainer has flagged as fragile — relevant warnings are surfaced inline as **WARY:** callouts in the affected section
- **SC** = Social Communication; **RRB** = Restricted/Repetitive Behaviors (the DSM-5 two-domain split used throughout)

**REVERSAL markers.** When a prior decision documented in this file is overturned by a later council, the original entry is preserved (history isn't rewritten) but a marker is appended directly under its heading:

> **REVERSED YYYY-MM-DD** — see entry "[Title of superseding entry]" for the current decision. Reason: [one sentence].

The forward pointer lives in the marker; the backward pointer lives in the `clinical-council reopens` tag in the new entry's commit message and in any inline code comment that flagged the reversal. Together they make the audit trail navigable from either end — a reader landing on a superseded entry learns immediately that it's no longer in force, without having to grep for `reopens` tags.

**Reading order by section:**

| Section | Type | Why it matters |
|---|---|---|
| [§1 State model & pipeline](#1-state-model--output-pipeline) | Map | Orientation; required for the rest |
| [§7 Therapy recommendations](#7-therapy-recommendations--override-system) | Cascade | Most consequential single mechanism in the app |
| [§9 ABA letter content](#9-aba-letter-content-rules) | Content rules | Highest historical bug density |
| [§4 DSM-5 criteria mapping](#4-dsm-5-criteria-mapping) | Decision table | Diagnostic gate |
| Others | Various | Read as needed for the area you're modifying |

---

## When to update this doc

Update **before merging** any change that touches:

- `render()`, `generateNote()`, `generateClinicalSummary()`, `_abaContent()`, `_iepLetterContent()`
- Any `rule*()` function (`ruleABA`, `rulePCIT`, etc.) or its conditions
- The `OV_DEFS` array or `resolveOv()`
- `syncABATargetsFromNeeds()`, `bridgeCogProfileToSpecifier()`
- The shape of `S` (added/removed/renamed properties)
- `getPron()`, `v3()`, `V3_MAP`, `aOr()`
- Any HTML control that adds/removes a value from a `Set` on `S`

After updating, bump the "Last verified against commit" line above and verify the change with the procedure in [§12 Maintenance protocol](#12-maintenance-protocol).

Functions documented here carry a `// keep docs/branching-logic.md in sync` comment near their definition as a reminder.

---

## 1. State model & output pipeline

The whole app is a single render loop over one state object `S`. There are no React components, no Redux store, no virtual DOM — every clinician input mutates `S` in place, then `render()` is called and rebuilds the visible output from scratch. The simplicity is the point: there is exactly one source of truth, and tracing a bug means tracing a property on `S` through the render pipeline.

### 1.1 Render pipeline

```mermaid
flowchart TD
    U["Clinician input<br/>(checkbox, radio, text)"] --> M[mutate S directly]
    M --> R[render]
    R --> V["validateCriteria()<br/>DSM-5 A/B/C/D/E gate"]
    R --> T[Tab visibility gates<br/>ABA + IEP]
    R --> N["generateRichHTML()<br/>(A&P note)"]
    N --> NG["generateNote()<br/>returns {main, assessment, plan}"]
    NG --> CS["generateClinicalSummary()<br/>(string, embedded in note)"]
    R --> A["generateABALetter()<br/>(if ABA tab active)"]
    A --> AC["_abaContent()<br/>returns content object"]
    R --> I["generateIEPLetterHTML()<br/>(if IEP tab active)"]
    I --> IC["_iepLetterContent()<br/>returns content object"]
    R --> UI[updateCriteriaBadge<br/>renderOverrides<br/>updatePriorExpander<br/>updateSectionHeaders]
```

The two letter generators each have a `*Plain()` sibling (`generateABALetterPlain()`, `generateIEPLetterPlain()`) that produces a copy-friendly plain-text version from the same content object — so when modifying letter content, edit the `_*Content()` builder and both renderings update.

**Pasted formatting.** `generateRichHTML(false)` is what "Copy formatted" puts on the clipboard. Its subsection headings (`── … ──` lines, printed without the dashes) and the DSM-5 table's group rows use the dark-gray document ink `DOC_INK` / `DOC_RULE` (`#374151` / `#e5e7eb`), the same pair the ABA and IEP letters use for their section headings (`DOC_SEC_STYLE`) and the on-screen letter preview reads as `--letter-ink` / `--letter-rule`; the invariants lane keeps the two pairs equal. The golden lane snapshots plain text only, so these colors are checked by that lane, not by the goldens. The colored bar beside each numbered plan problem is preview-only and never pasted.

**Preview follow (display only).** Every `render()` path calls `pvFollow(pre)` right after it fills `#notePreview`. It compares the text of the preview's leaf blocks (paragraphs, list items, table cells) inside `.note-doc` / `.aba-doc` with the previous render's, marks each changed block with `.pv-changed` (a short glow; with reduced motion the mark stays until the next change), and, if the change is off screen, scrolls the preview to it. The scroll target is the longest run of neighbouring changed blocks (so ticking Sleep difficulties shows the new sleep plan, not its one-line mention in the summary); when more than 40% of the blocks changed (diagnosis status, age group) it is the first change instead. Typed text marks without scrolling. The empty-form message has no sheet, so Clear All marks nothing. The choice of block is the pure `pvChangedIndexes()` / `pvPickTarget()` pair, unit-tested. The status banners above the sheet are outside `.note-doc` and never steer the view. It reads no `S` and changes no output; the copies come from the generators, not this DOM.

### 1.2 The `S` object — property reference

`S` is created once as `const S = initialState()` and never reassigned. `initialState()` is the only place the state shape is declared: `clearAll()` resets every field from a fresh `initialState()`, so the Clear All reset list can never drift from the properties below. Properties fall into a few categories:

**Demographics & visit:**

| Property | Type | Values | Drives |
|---|---|---|---|
| `ageGroup` | string | `'toddler' \| 'preschool' \| 'schoolAge' \| 'adolescent' \| 'youngAdult'` | §2 (age-group routing) |
| `pronouns` | string | `'he' \| 'she' \| 'they' \| ''` | §8 (pronoun resolution) |
| `visitType` | string | varies | Note opening sentence; Confirmed summary wording when no criteria are ticked (§4.3.1). It does not set the return-to-clinic interval, which is typed. |
| `rtcInterval` | string | varies | Plan section |
| `dbpFollowUp` | string | [§13.3](#133-follow-up-lines-a-standing-line-that-selections-override) |
| `diagStatus` | string | `'confirmed' \| 'suspected' \| 'ruleOut'` | §4, §5 (tab gates), §9 (ABA gate) |
| `insuranceType` | string | varies | ABA letter framing |

**Cognitive & adaptive profile:**

| Property | Type | Drives |
|---|---|---|
| `cogProfile` | string | Triggers `bridgeCogProfileToSpecifier()` → adds/removes specifiers; influences §3 (severity context), §9 (ABA target auto-add), §10 (IEP `accomIDMod`) |
| `cogDataSource` | string | Distinguishes confirmed vs suspected ID/GDD pathway. Value space (`comprehensive` / `screener` / `clinical` / `priorExternal`) is fixed; **visible labels are tier-conditional** — ID-tier shows IQ instruments (WISC, DAS, SB, WPPSI / KBIT-2R, RIAS-2, WASI-II), GDD-tier shows developmental instruments on the comprehensive line (Bayley-4, Mullen, Griffiths, DAYC-2) and a mix on the screener line (ASQ-3, SWYC, DAYC-2 Screener; **or KBIT-2R if age 4+**, since KBIT-2R is normed 4+ and is commonly encountered on preschoolers despite being an IQ screener rather than a developmental tool — the floor-effect warning at §11.6 fires for this case and distinguishes the preliminary-nature concern (all screeners) from the floor-effect concern (IQ screeners specifically)). `cogSourceSupportsConfirmation()` treats any `comprehensive` or `priorExternal` selection as confirmable regardless of which label is showing. Cleared on cogProfile ID↔GDD tier transition to prevent stale-label-matched-selection states. |
| `adaptProfile` | string | Adaptive functioning narrative |
| `adaptiveStandardized` | boolean | Gate for ID-confirmation strength |
| `unevenCog` + `unevenCogDesc` | boolean + string | Note prose for scatter |
| `strengths` | string | Plan section, IEP letter |
| `langLevel` | string | §6 indirectly; SLP rule indirectly |

**ASD severity (two-domain):**

| Property | Type | Drives |
|---|---|---|
| `asdLevelSC` | `'' \| '1' \| '2' \| '3'` | §3, ABA Level 2/3 trigger in `ruleABA` |
| `asdLevelRRB` | `'' \| '1' \| '2' \| '3'` | §3, ABA Level 2/3 trigger |
| `asdLevelJustificationSC` | string | Note prose only |
| `asdLevelJustificationRRB` | string | Note prose only |

**DSM-5 criteria (Sets):**

| Property | Members | Drives |
|---|---|---|
| `criteriaA` | subset of `{a1, a2, a3}` | §4 — all 3 required for complete |
| `criteriaB` | subset of `{b1, b2, b3, b4}` | §4 — ≥2 required; `b2` auto-cascades to `needsBehavior.add('rigidity')` |
| `criteriaC` / `D` / `E` | boolean each | §4 — all must be true for complete |
| `ev` | object mapping criterion key → evidence string | Prose for criterion bullets |

**Needs categories (Sets, all add-only via UI):**

| Property | Drives |
|---|---|
| `needsComm` | §6 (SLP rule), §9 (functional_comm target), §10 (`slp_school` service) |
| `needsBehavior` | §7 (ABA, PCIT rules), §9 (multiple targets), §10 (FBA, BSP accommodations) |
| `needsAdaptive` | §7 (OT rule), §9 (self_help, safety_skills, menstrual_care targets) |
| `needsSensory` | §7 (OT rule), §10 (sensory accommodations) |
| `needsMotor` | §7 (OT/PT rules), §7.10 (`toeWalk`, `gait`: gait problem), §10 (PT services) |
| `needsSocial` | §7 (social skills, ABA rules), §10 (social skills service) |

**Safety & clinical flags (Sets and booleans):**

| Property | Drives |
|---|---|
| `safety` (Set) | §7 (ABA `safety.size > 0`), §9 (urgency clause) |
| `comorbid` (Set) | §6 in full |
| `comorbidInPlan` (Set) | Filters which comorbidities appear in the Plan section vs Assessment only |
| `specifiers` (Set) | DSM-5 specifier display; populated by `bridgeCogProfileToSpecifier()` |
| `seizureConcern` | §7 (EEG, neurology) |
| `focalNeuroFindings` | §7 (neurology, genetics) |
| `neurologyNowForSeizure` | Neurology urgency framing |
| `sleepStudy` | §7 (sleep_ref) |
| `dysmorphism` | §7 (genetics) |
| `congenitalAnomalies` | §7 (genetics) |
| `developmentalRegression` + `regressionTiming` | §7 (genetics, neurology) |
| `prenatalAlcohol` | boolean — §7.9 (FASD flag 1: workup prose, genetics/audiology triggers, ophthalmology with `fasdFeatures`, Florida Center line) |
| `fasdFeatures` | boolean — §7.9 (FASD flag 2, independent of exposure; same wiring) |
| `paeEvidence` (Set) | §7.9 — NIAAA evidence categories composed into the exposure documentation line |
| `fasdDomains` (Set) | §7.9 — optional Hoyme/NIAAA diagnostic domains under `fasdFeatures`; enrich the features line only |
| `gaitExam` (Set) | §7.10 — gait exam findings (`contracture`, `impact`, and red flags `asymmetric`, `umn`, `lmn`, `lateOnset`, `history`), plus watch-only path inputs `notAssessed`, `heelsFlat`, `familyPT`; shown and counted only while `needsMotor` has `toeWalk` or `gait` |
| `paeQuantity` / `paeFrequency` / `paeTiming` | strings — §7.9 optional pattern detail under the `quantityFrequency` evidence category |
| `paeDetail` | string — §7.9 optional free-text sentence appended to the exposure line (PHI-hinted) |
| `labsOrdered` | string — §7.11 clinician's labs & studies list, kept as typed; prints as its own plan section (PHI-hinted) |

**Therapy & education status:**

| Property | Drives |
|---|---|
| `therapyStatus` | object `{slp, ot, aba, pt}` — current status displayed in plan |
| `behavFreq` | object `{tantrums, noncompliance, property, vocalDisruption, emotionalReg}` — informs severity language |
| `schoolPlacement` | string — IEP letter framing |
| `schoolDoc` | string — §5 (IEP tab gate) |
| `schoolSvc` (Set) | §10 — service block selection |
| `schoolSvcManualOff` | Set — services the clinician manually turned off; the auto-sync never re-adds them |
| `priorTesting` (Set) | Instrument names with `priorTestingOutcome[k]` and `priorTestingDate[k]` — cited in letters |
| `teacherMaterials` (Set) | School-supplied artifacts that informed assessment |
| `teacherMaterialsReturned` (Set) | Subset of `teacherMaterials` marked returned and reviewed — §4.5.2 (returned/awaited note split) |
| `evalProfileStatus` / `evalDxStatus` / `evalDxOutcome` | strings — §4.5.2 workup completion statuses (resolved by `evalPathSteps()`; reset on every `dxEvalPath` change) |

**ABA-specific:**

| Property | Drives |
|---|---|
| `abaTargets` (Set) | §9 — populated by `syncABATargetsFromNeeds()` |
| `abaTargetsAuto` (Set) | §9.2 — the `abaTargets` the sync added itself (gates the B1/B2 take-back); in `SEL_VIEW`, never exported |
| `abaSetting` (Set) | §9 — letter "settings" paragraph |
| `abaHours` | string — letter dosing line |

**Overrides:**

| Property | Drives |
|---|---|
| `overrides` | object, one key per rule; values `'auto' \| 'yes' \| 'no'`. See §7 |

**Primary care list (§13):**

| Property | Drives |
|---|---|
| `dbpFollowUp` | `'' \| 'pcp' \| 'dbp'` — the follow-up plan. `''` = not chosen (the list stays on its tab and is not in the note); `'pcp'` = no routine DBP follow-up; `'dbp'` = DBP follow-up continues. Also switches the Return to Clinic line, the gait recheck owner, and the depression plan's recheck line (§13.5) |
| `pcpInNote` | boolean, default `true` — whether the list is inserted into the A&P note once a plan is chosen |
| `pcpNotDiscussed` | boolean, default `false` — the follow-up plan was not discussed with the family at the visit; adds one line with a fill-in to the list's follow-up lines under plan `pcp` (§13.3) |
| `rxStartedToday` | boolean, default `false` — a medication was started or its dose changed at this visit; while a medication block prints it is open work, so a hand-back keeps one return visit (§13.3) |
| `antipsychoticRx` | boolean, default `false` — the child is on an antipsychotic; adds the `antipsychotic` monitoring row to the primary care list (§13.2) and counts as a medication for the `rxStartedToday` return visit. The note prints an `ANTIPSYCHOTIC MEDICATION` section with the same brace stops as the other medication blocks (no drug name, no dose) |
| `menstruates` | boolean, default `false` — the patient menstruates; the only gate for the `cycle` row of the primary care list (§13.2). The tool records no sex |
| `psychReasons` | Set — why psychiatry is involved: `mania_psychosis`, `treatment_failure`, `behavior_rx_failure`, `substance_use`, `safety`. Any entry turns the psychiatry referral on (§7.2 rule 10); labels in `PSYCH_REASON_LABELS` |
| `pcpOmit` | Set of `PCP_DEFS` row ids the clinician left out |
| `pcpFirst` | Set of `PCP_DEFS` row ids moved to the top of their group, in click order |
| `pcpExtra` | string, typed — the clinician's own lines, one per row, printed after the generated actions |

**UI / preview:**

| Property | Drives |
|---|---|
| `previewMode` | `'note' \| 'aba' \| 'iep' \| 'pcp'` — which tab is active |
| `traumaIncludeInIEP` | boolean — opt-in gate for disclosing trauma in the IEP letter (default `false` to protect educational record) |

The full property list is intentionally exhaustive — it doubles as a checklist when adding a new branch ("is the field I'm adding really new, or is there already a Set I should reuse?").

### 1.3 Where state values originate (plumbing reference)

This doc primarily describes how state on `S` shapes output. When you need to **add a new value** to a Set (a new comorbidity, a new override key, a new age group, a new ABA target), you also need to know where the value is defined and how the UI puts it into `S`. The plumbing varies by category:

| Value type | UI control | JS wiring |
|---|---|---|
| Comorbidity key (e.g., `'anxiety'`) | Checkbox in the Clinical Formulation section of the HTML form; `value` attribute = the key | Event listener writes `S.comorbid.add(value)` / `delete(value)` on change. ICD-10 codes and prose live in the per-comorbid cases inside `_iepLetterContent()` (§10) and the A&P note generator |
| Override key | Defined as a row in `OV_DEFS` array (`autism-ap-builder.html:3996–4005`); paired with a corresponding `rule*()` function | `renderOverrides()` reads `OV_DEFS` to render the pill UI; `cycleOverride()` / `setOverride()` write to `S.overrides[key]` |
| Age group | Radio button in the HTML form; `value` attribute = one of the five strings | Direct `S.ageGroup = value` on change |
| Needs-category key (e.g., `'rigidity'` in `needsBehavior`) | Checkbox in the relevant Needs section; `value` = key | Direct Set mutation on change |
| ABA target key | Checkbox in the ABA section of the form; auto-populated by `syncABATargetsFromNeeds()` (§9.2) and manually toggleable by clinician | Set mutation; sync function runs on every state change |
| Specifier key | Largely populated by `bridgeCogProfileToSpecifier()` (§12 / Architecture section in CLAUDE.md), with some manual checkboxes | Bridge function runs on cogProfile / cogDataSource / adaptiveStandardized changes |
| Criterion (e.g., `'a1'`, `'b2'`) | Checkbox in DSM-5 criteria section | Direct Set mutation. `b2` toggle additionally invokes the rigidity cascade (§4.4) |

**Pattern for adding a new comorbidity (worked checklist):**

1. Add a checkbox to the HTML form's Clinical Formulation section with `value="newKey"`
2. Confirm the checkbox event handler writes to `S.comorbid` (the generic handler should cover this — verify by reading the listener registration)
3. Add the key + ICD code to the per-comorbid mapping inside `_iepLetterContent()` (look for the comorbidity-phrase loop near line 3362)
4. Add a row to the A&P note's co-occurring conditions builder
5. If the comorbidity should fire a therapy rule, add the trigger condition inside the relevant `rule*()` (e.g., add `S.comorbid.has('newKey')` to `rulePsychotherapy`'s OR-chain). Psychiatry is by exception (§7.2 rule 10): a new diagnosis does not refer there on its own
6. If it warrants IEP-letter accommodations, add an entry to the `accomBeh` table (§10.8) via the per-comorbid switch
7. Update [§6.1 reference table](#61-comorbidity-reference-table) in this doc
8. Bump the "Last verified against commit" SHA

### 1.4 Alphabetical property index

For Ctrl-F navigation when you remember a property name but not its category:

| Property | Type | See |
|---|---|---|
| `abaHours` | string | [§1.2](#12-the-s-object--property-reference), [§9.6](#96-settings-and-hours) |
| `abaSetting` | Set | [§9.6](#96-settings-and-hours) |
| `abaTargets` | Set | [§9.2](#92-aba-target-population--syncabatargetsfromneeds) |
| `abaTargetsAuto` | Set | [§9.2](#92-aba-target-population--syncabatargetsfromneeds) |
| `academic` | boolean | [§9.2](#92-aba-target-population--syncabatargetsfromneeds), [§10.15](#1015-psychoeducational-evaluation-auto-recommendation) |
| `adaptiveStandardized` | boolean | [§1.2](#12-the-s-object--property-reference) |
| `adaptProfile` | string | [§1.2](#12-the-s-object--property-reference) |
| `ag` | Set | [§1.2](#12-the-s-object--property-reference) |
| `ageGroup` | string | [§2](#2-age-group-routing) |
| `asdLevelRRB` | string | [§3](#3-asd-severity-two-domain-model) |
| `asdLevelSC` | string | [§3](#3-asd-severity-two-domain-model) |
| `asdLevelJustificationRRB` | string | [§3](#3-asd-severity-two-domain-model) |
| `asdLevelJustificationSC` | string | [§3](#3-asd-severity-two-domain-model) |
| `behavFreq` | object | [§1.2](#12-the-s-object--property-reference), [§9.2](#92-aba-target-population--syncabatargetsfromneeds) |
| `cogDataSource` | string | [§1.2](#12-the-s-object--property-reference) |
| `cogProfile` | string | [§1.2](#12-the-s-object--property-reference), [§9.2](#92-aba-target-population--syncabatargetsfromneeds) |
| `comorbid` | Set | [§6](#6-comorbidity-cascade) |
| `comorbidInPlan` | Set | [§6](#6-comorbidity-cascade) |
| `congenitalAnomalies` | boolean | [§1.2](#12-the-s-object--property-reference) |
| `criteriaA` | Set | [§4](#4-dsm-5-criteria-mapping) |
| `criteriaB` | Set | [§4](#4-dsm-5-criteria-mapping) |
| `criteriaC` / `criteriaD` / `criteriaE` | boolean | [§4](#4-dsm-5-criteria-mapping) |
| `developmentalRegression` | boolean | [§1.2](#12-the-s-object--property-reference) |
| `diagStatus` | string | [§4.5](#45-confirmed-vs-suspected-diagnosis-paths), [§5.2](#52-the-aba-hard-gate) |
| `dxEvalPath` | string | [§1.2](#12-the-s-object--property-reference), [§4.5.1](#451-evaluation-path-output-on-a-confirmed-diagnosis) |
| `evalProfileStatus` / `evalDxStatus` / `evalDxOutcome` | string | [§4.5.2](#452-workup-completion-statuses-evalpathsteps) |
| `dysmorphism` | boolean | [§1.2](#12-the-s-object--property-reference) |
| `ev` | object | [§4](#4-dsm-5-criteria-mapping) |
| `fasdDomains` | Set | [§7.9](#79-fasd-flags--prenatal-alcohol-exposure--fasd-features) |
| `fasdFeatures` | boolean | [§7.9](#79-fasd-flags--prenatal-alcohol-exposure--fasd-features) |
| `focalNeuroFindings` | boolean | [§1.2](#12-the-s-object--property-reference) |
| `gaitExam` | Set | [§7.10](#710-toe-walking--gait) |
| `insuranceType` | string | [§1.2](#12-the-s-object--property-reference) |
| `labsOrdered` | string | [§7.11](#711-labs--studies-ordered) |
| `langLevel` | string | [§1.2](#12-the-s-object--property-reference) |
| `needsAdaptive` | Set | [§1.2](#12-the-s-object--property-reference) |
| `needsBehavior` | Set | [§9.2](#92-aba-target-population--syncabatargetsfromneeds), [§4.4](#44-side-effects-of-specific-criteria) |
| `needsComm` | Set | [§1.2](#12-the-s-object--property-reference) |
| `needsMotor` | Set | [§1.2](#12-the-s-object--property-reference) |
| `needsSensory` | Set | [§1.2](#12-the-s-object--property-reference) |
| `needsSocial` | Set | [§1.2](#12-the-s-object--property-reference) |
| `neurologyNowForSeizure` | boolean | [§1.2](#12-the-s-object--property-reference) |
| `overrides` | object | [§7](#7-therapy-recommendations--override-system) |
| `paeDetail` | string | [§7.9](#79-fasd-flags--prenatal-alcohol-exposure--fasd-features) |
| `paeEvidence` | Set | [§7.9](#79-fasd-flags--prenatal-alcohol-exposure--fasd-features) |
| `paeFrequency` / `paeQuantity` / `paeTiming` | string | [§7.9](#79-fasd-flags--prenatal-alcohol-exposure--fasd-features) |
| `prenatalAlcohol` | boolean | [§7.9](#79-fasd-flags--prenatal-alcohol-exposure--fasd-features) |
| `pcpExtra` | string (typed) | [§13.4](#134-editing-and-how-edits-survive-a-rebuild) |
| `pcpFirst` | Set | [§13.4](#134-editing-and-how-edits-survive-a-rebuild) |
| `pcpInNote` | boolean | [§13.1](#131-placement-a-tab-that-also-feeds-the-note) |
| `pcpNotDiscussed` | boolean | [§13.3](#133-follow-up-lines-a-standing-line-that-selections-override) |
| `rxStartedToday` | boolean | [§13.3](#133-follow-up-lines-a-standing-line-that-selections-override) |
| `antipsychoticRx` | boolean | [§13.2](#132-generation-rules) |
| `menstruates` | boolean | [§13.2](#132-generation-rules) |
| `psychReasons` | Set | [§7.2](#72-the-18-rules-at-a-glance) rule 10 |
| `pcpOmit` | Set | [§13.4](#134-editing-and-how-edits-survive-a-rebuild) |
| `previewMode` | string | [§5.4](#54-fallback-behavior) |
| `priorTesting` | Set | [§1.2](#12-the-s-object--property-reference) |
| `pronouns` | string | [§8](#8-pronoun--verb-agreement) |
| `regressionTiming` | string | [§1.2](#12-the-s-object--property-reference) |
| `rtcInterval` | string | [§1.2](#12-the-s-object--property-reference) |
| `safety` | Set | [§9.5](#95-safety-urgency-clause), [§7.2](#72-the-18-rules-at-a-glance) |
| `schoolDoc` | string | [§5.3](#53-the-iep-hard-gates) |
| `schoolPlacement` | string | [§1.2](#12-the-s-object--property-reference) |
| `schoolSvc` | Set | [§10.11](#1011-service-rationale-blocks) |
| `schoolSvcManualOff` | Set | [§10.14](#1014-the-schoolsvcmanualoff-tracking) |
| `seizureConcern` | boolean | [§7.2](#72-the-18-rules-at-a-glance) |
| `sleepStudy` | boolean | [§7.2](#72-the-18-rules-at-a-glance) |
| `specifiers` | Set | [§9.7](#97-specifier-display--intentional-omissions), [§10.13](#1013-specifier-edge-cases) |
| `strengths` | string | [§1.2](#12-the-s-object--property-reference) |
| `teacherMaterials` | Set | [§1.2](#12-the-s-object--property-reference), [§4.5.2](#452-workup-completion-statuses-evalpathsteps) |
| `teacherMaterialsReturned` | Set | [§4.5.2](#452-workup-completion-statuses-evalpathsteps) |
| `therapyStatus` | object | [§1.2](#12-the-s-object--property-reference) |
| `traumaIncludeInIEP` | boolean | [§6.4](#64-the-trauma-iep-gate), [§10.9](#109-trauma-opt-in-gate) |
| `unevenCog` / `unevenCogDesc` | boolean / string | [§1.2](#12-the-s-object--property-reference) |
| `visitType` | string | [§1.2](#12-the-s-object--property-reference) |

---

### 1.5 Form-section defaults and auto-open (UI only)

Four form sections start **collapsed** on load and after Clear All: Medical & Referral Flags (`#sh-medflags`), Comorbid Conditions (`#sh-comorbid`), Safety Counseling (`#sh-safety`), and Adjust Referrals (`#sh-overrides`). Measured against the golden fixtures on 2026-11-08, each is entered by fewer than one scenario in five, yet all sat fully open for every visit; collapsing them roughly halves the visible form for a typical visit. This never touches `S` or any output: the golden lane is blind to it by design.

**Declared in one place.** `SEC_TABLE` (just after `setSecOpen()`, under the SECTION DEFAULTS + AUTO-OPEN banner) has one row per collapsed-by-default section; being in the table is what makes a section start collapsed. Each row carries two pure predicates that read only `S`:

| Row | `content` ("holds data"; also drives the header dot/summary) | `relevant` ("the visit's other findings make this section the next step") |
|---|---|---|
| `medflags` | `medflagsLabels().length>0` (work-up flags, genetics flags, FASD, gait exam findings, labs text, social work) | `gaitFindings().active` (toe walking or gait concern under motor needs makes the gait exam due) |
| `comorbid` | `S.comorbid.size>0` | none |
| `safety` | `S.safety.size>0` | elopement, self-injury, or aggression under behavior needs; `commSafety` under adaptive needs; `strangerDanger` |
| `overrides` | `overrideCount()>0` (a manual yes/no on any pill; `socialWork` is not in `S.overrides` and is not counted) | none |

The markup carries the same state (`class="sec-head collapsed"` on the head, `class="sec-body hidden" inert` on the body) so the first paint is right before the script runs; `initSectionToggles()` re-applies the table at init, and the invariants lane (section H) fails if the table and the markup disagree.

**Auto-open is edge-triggered and one-way.** `updateSectionHeaders()` ends with `autoOpenSections()`, which runs on every `render()` path (including the ABA/IEP preview early returns). `sectionRelevance()` reads the table into `{key:{content,relevant}}`; `secAutoOpenKeys(prev,cur)` returns the keys whose `content` or `relevant` rose false→true since the previous pass; each opens once via `setSecOpen()`. A steady true never re-opens (so the per-keystroke renders from the text boxes cannot fight a clinician who folded a section), and nothing is ever auto-closed. Presets go through the same path: they click real controls with render suspended, so the one final `render()` opens whatever they populated (P5 and the ADHD modifier tick comorbidities). `setSecOpen(head, open)` is the only writer of the three attributes that must move together (`hidden` + `inert` on the body, `collapsed` on the head, `aria-expanded` on the button); `toggleSec()`, init, auto-open, Clear All, and the toolbar all route through it.

**Clear All** calls `resetSections()` before its final render (`setPreviewMode('note')`, see §5.4): the edge memory is emptied and the four defaults re-collapse; since `S` is already blank, that render sees no rising edge. Sections outside the table keep whatever state the clinician left them in.

**Toolbar.** The "Expand all" / "Collapse all" button (`#secToggleAllBtn`, `toggleAllSections()`) sits at the right of the Quick start bar, at the top of the form, and acts on every on-screen section head; a display-gated section (the ABA parameters block) is skipped so it cannot make the label read "Expand all" while everything visible is open. The label is re-synced by `syncSecToggleAll()` after any open/close.

**Section index.** A sticky jump list (`#secIndex`, `renderSecIndex()`, called at the end of `updateSectionHeaders()`) sits at the top of the form column on screens wider than 768px; phones keep their sticky section heads instead. It lists the sections `allSecHeads()` returns (so age-hidden sections drop out), named by a short form of each visible title (`SI_LABELS`: Medical flags, Follow-up, Adjust referrals, and so on; not the Slate kickers, which differ), with a screen-reader-only ", has entries" when the dot is green, with a dot that mirrors the head's has-content dot. A jump opens the section through `setSecOpen()`, scrolls it under the bar, and moves focus to its header button. The section at the top of the column is marked `.si-here`; the one just jumped to keeps the mark until a hand scroll, Tab into another section, Expand/Collapse all, or Clear All, because the last sections are too short to reach the top.

Adding a fifth collapsed section is one `SEC_TABLE` row plus the two markup classes on its head and body; adding a relevance trigger is one more clause in that row's `relevant`. Both are unit-tested in `tests/unit.mjs` ("sections:" and "secAutoOpenKeys:" cases).


### 1.6 Export / restore selections

The header button **Export / Restore** opens a panel (`#selDialog`) with two halves: the current form as a one-line **selections string** with a Copy button, and a paste box with a Restore button. The string holds clicked choices only, so the form can be carried between sessions or kept as a personal starting point without storing anything in the browser.

**Format.** `APB<version>;key=value;key=a,b;key=k:v,k:v`, values URI-encoded (the only value that needs it today is the ADOS-2 module, `Module%203`). Keys are `S` property names. Only values that differ from `initialState()` are written, so an empty form exports as `APB1`. Sets keep their click order, because some generators list items in that order.

**What is saved is declared in one table.** `SEL_FIELDS` maps each saved `S` property to a type: `one` (single choice), `flag` (boolean), `many` (Set), `map` (object of single choices: `therapyStatus`, `priorTestingOutcome`, `overrides`). `SEL_TYPED` lists the typed fields, which are never exported: `unevenCogDesc`, `strengths`, both level justifications, `rtcInterval`, `pcpExtra`, `ev.*`, `behavFreq.*`, `labsOrdered`, `paeDetail`, `teacherMaterialOther`, `iepInstruments`, and `priorTestingDate` (a typed year, left out by decision 2026-11-12). `SEL_VIEW` holds `previewMode` and `abaTargetsAuto` (which targets the ABA sync added itself; it has no control, so a Full restore leaves it empty and every restored target counts as hand-ticked). Text that a chip writes into a typed field (strength chips, evidence chips, the echolalia auto-fill of B1 evidence) is typed text for this purpose and is not exported. The unit lane fails if an `initialState()` key is in none of the three lists, so a new `S` property cannot ship unclassified.

**Two export levels.** `SEL_TEMPLATE` lists the fields exported at the default **Template** level: visit type, age band, language level and modifiers, the six needs Sets plus `emotionalReg` / `academic` / `strangerDanger`, requested teacher materials, safety and anticipatory-guidance topics, the two DSM display toggles, insurance category, ABA hours and settings, referral overrides, and `pcpInNote` (whether the primary care list is added to the note, a display preference like the DSM toggles). Everything else is exported only at **Full**: the follow-up plan and the primary care list edits (`dbpFollowUp`, `pcpOmit`, `pcpFirst`: a disposition and edits made for one child, and an edit's row id shows which condition produced the row), the diagnostic determination (status, levels, criteria), pronouns, cognitive and adaptive profile, specifiers, medical flags, exposure history, comorbid conditions and their sub-options, prior testing and work-up results, therapy status, social work, school placement and documentation. A field absent from `SEL_TEMPLATE` is Full-only, so a new field defaults to the narrower export. Template drops the derived `rigidity` need, since it depends on criterion B2, which Template omits. For the same reason `schoolSvc`, `schoolSvcManualOff` and `abaTargets` are Full-only: the add-only syncs fill them from omitted fields as well (`sped` from an ID profile, `counseling` from a comorbid diagnosis, `transitions` from B2), so exporting them would disclose what Template leaves out. A Template string carries the marker `scope=template`, and restoring one runs `syncABATargetsFromNeeds()` and `syncSchoolSvcFromNeeds()` to rebuild both from the restored needs; services or targets that were hand-picked beyond what the needs imply are not carried by a Template. The panel always reopens at Template.

**Restore.** `decodeSelections(str, allowed)` is pure. `allowed` comes from `selAllowed()`, which reads the values the page's own controls can produce (radio and checkbox `value`s, menu options, modifier chip ids, plan pills, override keys). A key not in `SEL_FIELDS`, or a value no control offers, is dropped; a typed-field key is dropped the same way because it is not in `SEL_FIELDS`. This whitelist is what prevents a hand-edited string from carrying text into the form. `applySelectionState()` then runs `clearAll({confirmed:true})`, assigns the decoded fields, and calls `paintFormFromState()`, which sets every control and reveal-on-check row from `S` (`SEL_SUBROWS` holds the row predicates; the invariants lane checks every hidden-by-default `...Row` id is covered). For a Full string the add-only syncs are not re-run, so the restored form equals the exported one, with one exception: the visibility helpers `paintFormFromState()` calls (`updateAgeBasedVisibility()`, `toggleBifSpecifierGate()`) and `render()` still enforce their rules, so a state they forbid is corrected and reported, not reproduced. The form itself is not known to produce such a state any more: the one known route, "Unspecified delays" (`cogProfile='gdd'`) surviving a preschool to school-age switch, was closed when the age cleanup began reading `GDD_COG_PROFILES` (all four GDD values). A string exported before that fix, or a hand-edited one, can still carry `cogProfile=gdd` with a school-age band; restore then clears the profile and its GDD specifier and reports both. Restore replaces the whole form, typed text included; the output tab being viewed is kept: `clearAll()` returns to the note tab, so `applySelectionState()` saves `S.previewMode` first and ends with `setPreviewMode(mode)` (the §5.4 fallback still applies if the restored case does not offer that letter). `clearAll()` hides its reveal-on-check rows from the same `SEL_SUBROWS` table, so Clear All and Restore cannot disagree about which rows exist.

| Situation | Behavior |
|---|---|
| Form empty, version matches, nothing dropped | One click: form restored, panel closes, toast reports the count |
| Form holds selections or typed text | First click warns that the form will be replaced; the button reads "Restore anyway"; second click proceeds. Editing the paste box cancels the pending confirmation |
| String version differs from `SEL_VERSION` (after any `SEL_MIGRATIONS`) | Same two-step warning; recognised keys are applied on the second click and the panel stays open with a check-the-form notice |
| Unknown keys or values | Applied without them; the panel stays open and reports a count, naming an item only when it is one of this tool's own field names (never a value, and never any other token from the paste: a surname is as key-shaped as a field name) |
| The form's own rules reject part of the state (`selDropped()`): an age gate, the BIF gate, a therapy status whose referral is inactive, or a sub-option whose parent is off (`selPruneOrphans()`: a field in `SEL_ROW_FIELDS` whose reveal row is closed, a `comorbidInPlan` / `teacherMaterialsReturned` member missing from its parent Set per `SEL_SUBSETS`, a work-up status without its evaluation path) | The rest is applied; the panel stays open and names the affected fields, and says the note may differ from the source |
| Text that does not start with `APB<digits>` | Rejected; nothing changes |

The paste box is emptied after every restore.

**Panel behavior worth keeping.** The panel is a native modal `<dialog>`, so everything outside it is inert while it is open. Two consequences: the Copy confirmation is repeated in `#selAnnounce` inside the dialog, because `flashBtn()` speaks through `#srAnnounce`, which a screen reader cannot hear from behind the modal; and focus is placed on the selected level button on open, not on Close, which is first in the markup. While a restore is waiting for its second click the button carries `.is-danger` and the status sits directly under it; `selDisarm()` clears both. In the Warm theme the selected level button uses `--blue-dark`, since white on Warm's `--accent` is 3.97:1.

**Versioning.** The key names and control values are a compatibility contract with strings clinicians have already saved. Renaming an `S` property in `SEL_FIELDS`, or a control `value`, requires bumping `SEL_VERSION` and adding `SEL_MIGRATIONS[oldVersion]` (a function from the old `[key, rawValue]` pairs to the new ones). The unit lane pins one literal version-1 string, and `tests/selections-vocabulary.json` records every field and every option a string of the current version may contain. The invariants lane compares that snapshot with the page: an addition asks for a refresh (`npm run test:update-selections`) and a decision about `SEL_TEMPLATE`; a removal or rename fails, and the refresh refuses it until `SEL_VERSION` has been bumped. This is what keeps a form change from silently dropping a selection out of strings already saved. Section M of the same lane reads every literal `APB<n>;key=...` example in README.md, CLAUDE.md, `tests/README.md` and `docs/` and holds it to the current version, the vocabulary, and (for a `scope=template` example) `SEL_TEMPLATE`, so a documented example cannot go stale.

**Why sub-options are pruned.** The change handlers clear a sub-option when its parent is unticked, so the form never holds, say, a depression safety answer without Depression. A hand-edited or cross-version string could. Left alone the value sits hidden in `S`, rides along in the next Full export, and appears pre-selected when the parent is ticked later, so `applySelectionState()` calls `selPruneOrphans()` before painting and the panel reports what was reset. Fields the form itself leaves independent are not pruned: a prior-test outcome or ADOS-2 module without its instrument ticked (both menus stay visible), manual pins (`specifiersManuallySet`, `schoolSvcManualOff`), and `neurologyNowForSeizure`, whose checkbox is always on screen.

**Copying.** `writeClipboardText()` resolves true only when the text reached the clipboard, and its `execCommand` fallback places its temporary box inside an open `<dialog>` (a selection in the inert page behind a modal cannot be copied). Every copy button flashes "Copied" only on true; otherwise the note and letter buttons show a warning toast (`COPY_FAILED`, which names both Ctrl+C and Cmd+C) and the panel shows the message in `#selStatus` with the string selected for Ctrl+C.

**Browser check.** `paintFormFromState()` cannot run in the Node lanes. `.claude/skills/verify/scripts/roundtrip.js` clicks 300 seeded random forms, exports, clears, restores, and requires every control, sub-row, pill, the note and both letters to match; run it after changing a form control or handler, `clearAll()`, `updateAgeBasedVisibility()`, or any `SEL_*` table.

**PHI residual.** No single exported field is PHI, and typed text cannot enter or leave through a string. The residual is the one already carried by the form itself: enough categorical fields together can single out a child in a small population, and a Full string is exactly that combination in portable form. Mitigations in the panel: Template is the default and omits the child-specific fields; a Full string that carries a category in `SEL_SENSITIVE` (mental-health and other diagnoses, prenatal alcohol exposure, family and social circumstances, genetic and neurological findings) shows a named notice; a standing warning tells the clinician not to store a string beside a name, MRN, date, or in a patient-named file; the panel is excluded from print. What the tool cannot control is where a copied string is kept. A string stored next to an identifier is part of that patient's record and should be handled as PHI.

---

## 2. Age-group routing

`S.ageGroup` is the most widely-consulted property in the app — more than fifteen distinct output branches read it. The five values map to clinical-developmental windows, not strict age ranges, but the tool labels them with conventional ages for clinician convenience:

| Value | Convention | Why this break exists |
|---|---|---|
| `'toddler'` | 12–35 mo | Pre-Part C boundary; Early Steps eligibility; no IEP |
| `'preschool'` | 3–5 y | FDLRS / pre-K services; NDBI is appropriate |
| `'schoolAge'` | 6–11 y | School-based services; FBA-based ABA framing |
| `'adolescent'` | 12–17 y | Self-advocacy, consent education, vocational pre-planning |
| `'youngAdult'` | 18+ y | Adult workplace framing; legal-consequence awareness |

### 2.1 Content branches by age group

The branches below all read `S.ageGroup` directly or via one of four module-scope helpers: `isYoung()` (toddler or preschool), `isSchoolAgePlus()` (school-age, adolescent or young adult), `isTeenPlus()` (adolescent or young adult; the ABA letter aliases it as `isOlderForABA`) and `isPartBAge()` (everyone but toddlers: the IDEA Part B boundary used by the school section, the school-service sync and `iepLetterEligible()`; an unset age counts as Part B).

| Branch | Line | Condition | Effect |
|---|---|---|---|
| IEP tab visibility | 3938 | `ageGroup !== 'toddler'` (plus `schoolDoc !== ''`) | Hide IEP tab for toddlers |
| School-section Part B band in the note | ~3120–3200 | `ageGroup !== 'toddler'` | Toddlers (IDEA Part C) get only the Early Steps bullet ("age under 36 months" + promptness caveat) and a Part C→Part B transition line; the placement / IEP-doc / school-services band, the IEP/504 accommodations, the SLP/OT "school-based vs clinic-based" clauses, and the concurrent-billing note are all suppressed |
| `syncSchoolSvcFromNeeds()` toddler gate | ~6150 | `ageGroup === 'toddler'` → early return | No Part B school services are auto-populated for toddlers (see [§10.15](#1015-psychoeducational-evaluation-auto-recommendation)) |
| §"School & Educational Supports" form section hidden + dynamic folios | end of `updateAgeBasedVisibility()` | `ageGroup === 'toddler'` | The whole form section (`sh-school`'s `.section` wrapper) is hidden, stale Part B state is torn down (placement, doc, services + DOM controls), and the **visible section folios are resequenced** over the canonical 9-id list so toddlers see a contiguous 1–8. Nothing reads `.sec-folio` (dot/summary logic keys on `sh-*` ids), so the renumber is display-only — keep it that way |
| NDBI vs FBA prose in ABA letter | 2067–2068 | `isYoung()` → NDBI; `'schoolAge'` → FBA | Letter language shifts |
| Cognitive-profile tier age gates | 4494, 4505, 4517 | `young` hides ID tier + BIF radios; `older` hides GDD tier | DSM-5/AACAP: ID/BIF require IQ testing (unreliable <5); GDD doesn't apply ≥5. Teardown clears `cogProfile` and calls `bridgeCogProfileToSpecifier('')` to drop the matching specifier, then `clearIdGddEvidenceFlags()`. The GDD-tier test reads `GDD_COG_PROFILES` (all four values, including the ungraded `gdd`), the same list `currentClinicalPathway`, `toggleCogDataSourceVisibility`, `COG_PROFILE_COMPAT` and the tier-transition guard use; the invariants lane fails on an inline copy |
| Adolescent/adult safety targets | 2099 | `['adolescent','youngAdult'].includes(ageGroup)` | Add consent education + legal awareness to safety targets |
| ABA modality emphasis | 2105 | `['schoolAge','adolescent','youngAdult'].includes(ageGroup)` | NET primary, DTT only for initial acquisition |
| Self-advocacy in psychotherapy goals | 2125 | adolescent/youngAdult | Integrates self-determination language |
| KBIT-2R cognitive screening recommendation | 1883–1884 | `≥ preschool` | Recommend if no prior cognitive testing |
| `'academics'` ABA target gating | 4557 | `S.academic && isYoung()` | Toddler/preschool only — school-age academics are IDEA/FAPE territory; including in ABA letter risks claim denial |
| EIBI / Cochrane reference | 3203 | `isYoung()` | Added to ABA letter evidence section |
| Social skills group rule | 1377 | `['preschool','schoolAge','adolescent'].includes(ageGroup)` | Toddlers excluded (developmental fit); young adults excluded (use psychotherapy instead) |
| FDLRS rule (Florida pre-K) | 1430 | `'preschool'` AND not in public school | FDLRS referral |
| Early Steps rule | 1426 | `'toddler'` | Part C referral |
| Preschool SLP/OT goals and motor lines (IEP letter) | `_iepLetterContent()` `preschool` | `ageGroup === 'preschool'` | Swaps the school-age wording (narrative organization, figurative language, academic vocabulary, pencil grip, letter formation, keyboarding, cafeteria routines, written tasks) for routine- and play-anchored goals, a pre-writing motor impact line, and an adapted-materials motor accommodation with PT or adapted PE *consultation*. The preschool expressive goal is tiered by language level: `isMinVerbal()` (no AAC mention, because the AAC goal always fires alongside it), `'phrase'`, `'simpleSentence'`, `'conversational'`/`'ageAppropriate'` (only reachable when the clinician checks Expressive by hand, since the language-level sync never auto-adds it at those levels), anything else (unclear or blank level). No letter line says "preschool" (kindergartners are sometimes entered as preschool). Council 2026-09-22 |
| Preschool motor accommodation (A&P note) | IEP/504 accommodations block | `ageGroup === 'preschool'` | Note-voice counterpart of the letter's preschool motor accommodation; families read the note in the portal, so the two must agree |
| School-age+ expressive goal tiers (IEP letter) | `_iepLetterContent()` SLP block | not preschool; `isTeenPlus()` adds teen wording | Tiered like preschool: `isMinVerbal()` (functional communication; no AAC repeat), `'phrase'`, `'simpleSentence'`, `'unclearSLP'` (neutral line deferring to the school SLP evaluation), anything else (the narrative line). Teens: minimally verbal ends "across school and community settings, including work-based learning where it is part of the student's program…"; phrase/sentence add a self-advocacy clause; fluent adds "organizing explanations for coursework and self-advocacy". "Vocational" is avoided because `isTeenPlus()` starts at 12. Follow-up council 2026-09-22 |
| OT self-care goal (IEP letter) | `_iepLetterContent()` `selfCareItems` | toileting / hygiene / dressing / feeding_adl checked | Names only the checked areas in age-banded wording (preschool / school-age / teen; 6+ says "bathroom independence", never "toileting"), closed with "and related self-care routines". Community safety/independence and menstrual care do not feed it, and (since 2026-09-26) do not auto-add school OT either, so OT never prints without a goal on their account. `SELF_CARE_ITEMS` keys must match the module-scope `SCHOOL_SELF_CARE` |
| LD problem block (A&P note) | `generateNote()` LD block | confirmed domains | Heading, codes, and assessment sentence name every confirmed domain in DSM-5-TR order (reading, written expression, mathematics), e.g. "with impairment in reading and with impairment in written expression (F81.0, F81.81)". Classroom accommodations are domain-matched; reading without written expression gets a conditional spelling line; the suspected interim line is matched to the area of observed difficulty. The block prints even without the note's general IEP/504 list, so it stands alone |
| Audiology — speech-driven | 1419–1420 | `isYoung() && speechConcern` | Audiology fires; older children assumed already screened |
| QbTest age gate | 1424 | `['schoolAge','adolescent','youngAdult'].includes(ageGroup)` | Excludes toddler/preschool (instrument norms start at 6) |
| ABA target labels | 3149–3155 | `isOlderForABA()` | "play skills" → "social-pragmatic skills for workplace"; "self-help" → "independent living" |
| Visual schedule format in IEP | 3559–3560 | Calibrated to age | Pictorial for young/non-reading; written for verbal/older |

### 2.2 Pronoun fallback by age

When `S.pronouns` is `''` (unspecified), `getPron()` falls back to a noun phrase that depends on age (see [§8](#8-pronoun--verb-agreement)):

- `adolescent` / `youngAdult` → `"the individual"`
- All others → `"the child"`

### 2.3 What does *not* depend on `ageGroup`

Worth knowing — these look like they should be age-gated but aren't:

- DSM-5 criteria counts (§4) — diagnostic gates are age-independent
- ASD severity levels (§3) — Level 1/2/3 descriptions apply across ages
- The comorbidity Set (§6) — every comorbidity rule fires regardless of age (downstream service rules may then gate on age)
- The `safety` Set effects in the ABA letter urgency clause (§9.4)

If you find yourself wanting to add an age gate to one of the above, double-check the clinical rationale — these were deliberately kept age-agnostic.

---

## 3. ASD severity (two-domain model)

DSM-5 specifies ASD severity **per domain** — a patient can require Level 2 support for social communication and Level 1 for restricted/repetitive behaviors, and the diagnostic write-up must say so explicitly. The app enforces this by exposing two independent severity fields and **never collapsing them into a single `asdLevel`**.

### 3.1 The two fields

| Property | Values | Domain |
|---|---|---|
| `S.asdLevelSC` | `'' \| '1' \| '2' \| '3'` | Social Communication |
| `S.asdLevelRRB` | `'' \| '1' \| '2' \| '3'` | Restricted/Repetitive Behaviors |
| `S.asdLevelJustificationSC` | free text | Clinician note for SC level |
| `S.asdLevelJustificationRRB` | free text | Clinician note for RRB level |

There is **no `S.asdLevel`**. Searching for one means the code reading it is wrong.

### 3.2 The combined-level rule

Several output contexts need a single representative level — the ABA letter's overall medical-necessity paragraph, the IEP letter's label line, the badge in the form's header. The derivation is the same in all three places (`autism-ap-builder.html:1467`, `:3099`, `:3349`):

```javascript
const asdLevelKey = (S.asdLevelSC && S.asdLevelRRB)
  ? String(Math.max(parseInt(S.asdLevelSC), parseInt(S.asdLevelRRB)))
  : S.asdLevelSC || S.asdLevelRRB || '';
```

Read it as:
- **Both set** → take the higher (more severe) of the two
- **Only one set** → use that one
- **Neither set** → empty string (downstream code shows `"(level not specified)"` fallback)

The "take the higher" rule is intentional and clinically conservative: a patient at Level 2 RRB and Level 1 SC gets the Level 2 narrative in their ABA medical-necessity letter, supporting the higher-intensity authorization their RRB severity justifies.

### 3.3 Where the combined level surfaces

| Use site | Line | Content driven |
|---|---|---|
| Header badge ring chart | 1467 | Visual summary of combined level |
| ABA letter — narrative | 3091–3098 | Level-specific paragraph from `levelData[asdLevelKey]` |
| ABA letter — diagnosis line | 3239 | "Level X (Requiring Substantial Support) — Social Communication and Restricted/Repetitive Behaviors" |
| IEP letter — severity classification | 3349 | "Level X (requiring substantial support)" label |

### 3.4 Where the per-domain levels surface

| Use site | Line | Reads |
|---|---|---|
| `asdLevel23()` helper (ABA trigger) | 1255 | `asdLevelSC >= '2' \|\| asdLevelRRB >= '2'` — a reason in `ruleABA`, and the note's ABA rationale when no specifier reason applies. It does not drive `rulePsychiatry`, which reads no severity (§7.2 rule 10) |
| A&P note severity paragraph | various | Both domain levels + justification text are printed separately |

### 3.5 LEVEL_LABELS and LEVEL_DESC

Defined at `autism-ap-builder.html:1452–1465`. These are display constants used in the note and both letters:

- **Level 1** — "requiring support"
- **Level 2** — "requiring substantial support"
- **Level 3** — "requiring very substantial support"

Each has separate description text for SC and RRB. If DSM updates the language, edit these constants — they're the single source of truth for the labels.

---

## 4. DSM-5 criteria mapping

DSM-5 requires five criteria for an ASD diagnosis: **all three** of Criterion A (social communication), **at least two** of Criterion B (restricted/repetitive behaviors), and three Boolean gates (C: symptom onset in early development; D: clinically significant functional impairment; E: not better explained by ID/GDD alone).

### 4.1 The fields

| Property | Type | Members / values |
|---|---|---|
| `S.criteriaA` | Set | subset of `{a1, a2, a3}` |
| `S.criteriaB` | Set | subset of `{b1, b2, b3, b4}` |
| `S.criteriaC` | boolean | symptom onset criterion |
| `S.criteriaD` | boolean | functional impairment criterion |
| `S.criteriaE` | boolean | differential criterion |
| `S.ev` | object | per-key evidence strings keyed `a1, a2, a3, b1, b2, b3, b4, c, d, e` |

### 4.2 The diagnostic gate

`validateCriteria()` at `autism-ap-builder.html:1443`:

```javascript
return {
  aCount: S.criteriaA.size,
  bCount: S.criteriaB.size,
  cde: S.criteriaC && S.criteriaD && S.criteriaE,
  complete: S.criteriaA.size === 3 && S.criteriaB.size >= 2 && cde
};
```

Decision table:

| `aCount` | `bCount` | `cde` | `complete` | Display |
|---|---|---|---|---|
| 3 | ≥2 | true | **true** | ✓ DSM-5 criteria complete |
| any other combination | | | **false** | Form proceeds, but if `diagStatus === 'confirmed'`, warning banner fires |

### 4.3 The "confirmed but incomplete" warning

If the clinician sets `diagStatus = 'confirmed'` but `validateCriteria()` returns `complete: false`, the form displays a warning banner showing what's missing (`autism-ap-builder.html:3966`). The banner format:

> ⚠ DSM-5 criteria incomplete — A: 2/3 · B: 1/4 · C/D/E: missing C

The warning is non-blocking — the clinician can still proceed (the tool serves cases where the clinician *intends* to document an exception). But the banner is intentionally prominent so an omission isn't accidental.

A second banner of the same kind, **⚠ Coding Warning**, fires when the `withID` specifier is checked but no ID severity tier is selected in Cognitive Profile. The note itself still codes `F79` (unspecified severity) and reads correctly as signed; the prompt to pick a severity lives only on screen. It used to be a bracketed "documentation note" inside the note text, which the placeholder rule forbids (brackets paste verbatim into Epic and can be signed into the chart). The IEP letter keeps its own brace-placeholder prompt for the same gap (`idDocPrompt`, §10), because that letter is the one the school reads.

#### 4.3.1 What the Confirmed clinical summary prints (council 2026-11-13/14)

The banner above is on-screen only. The note's own summary (`generateClinicalSummary()`, `diagStatus === 'confirmed'`) never asserts criteria that are not ticked. `criteriaGaps()` returns the unmet parts of the gate in DSM order (`Criterion A n of 3`, `Criterion B n of 4` when fewer than 2, `Criterion C/D/E not confirmed`); it is empty exactly when `validateCriteria().complete`.

| Criteria state | Visit type | Summary prints |
|---|---|---|
| complete | any | The existing sentence: counts, C/D/E, functional domains, "meets full DSM-5 criteria". Its pointer reads "as documented in the DSM-5 criteria table" when `showDSMTable`, "...criteria below" when only `showDSMLines`, and nothing when neither prints. |
| none ticked | `followup` | "Autism spectrum disorder was diagnosed previously ({year and setting of diagnosis, e.g. this clinic or outside psychological evaluation}); DSM-5 criteria were not re-documented at this visit." |
| any other gap | any (including a partial follow-up and a blank visit type) | "The diagnosis of autism spectrum disorder is confirmed. {DSM-5 criteria incomplete in this note (*gaps*): state the basis for the diagnosis or the evaluation it rests on}" |

One brace stop replaces the count, the C/D/E claim and "meets full DSM-5 criteria", so the contradiction cannot be signed (Epic's F2 stops on it). The FASD paragraph's "established based on the DSM-5 criteria documented above" (§7.9) is council-ratified and unchanged; it is true once the stop is answered. The remaining case (follow-up, FASD flags, nothing ticked) is on the FASD council's deferred list.

**Criterion E fill-in.** When the criteria are complete and an ID/GDD specifier is set (`withID`, `withSuspectedID`, `withGDD`, `withSuspectedGDD`), the summary asserts the deficits "exceed what would be expected from intellectual disability or global developmental delay alone". If `S.ev.e` is blank, that sentence ends with `({basis for Criterion E: how social communication falls below what is expected for developmental level})` (attending sign-off 2026-11-14). It fires only on complete criteria, so a sentence never carries two stops.

**Evidence hints (form only).** Under each criterion's evidence box, `updateEvHints()` (from `render()`) shows `evidenceHint(k)` in the amber `.lab-warn` style: "Ticked, no evidence entered" or "Evidence entered, not ticked". The hints never print and never tick anything; any diagnosis status. Typed or chip evidence is read as a positive finding, because clinicians rarely write negative findings there.

**Check all / Clear all criteria.** "Check all criteria" (`dsmCheckAll`) ticks A1-A3, B1-B4, C, D and E and enters no evidence (the hints then show on every row until evidence is typed). Both it and "Clear all criteria" run the ABA and school syncs, so the B1/B2 targets appear, and sync-added ones are taken back, at once (§9.2).

### 4.4 Side effects of specific criteria

A few criteria toggle other state when set, beyond their own membership:

| Trigger | Auto-side-effect | Line | Rationale |
|---|---|---|---|
| Echolalic modifier chip clicked | `criteriaB.add('b1')`; pre-fills `ev.b1` with "Scripted/echolalic speech"; runs the ABA/school syncs (so `reduce_stereotypy` follows at once) | 4090–4098 | Echolalia is the textbook B1 finding; reduce data-entry burden |
| `criteriaB.has('b2')` becomes true | `needsBehavior.add('rigidity')`; via §9 cascade adds `'transitions'` ABA target | 4567, 4566 | B2 (insistence on sameness) is operationally the same as the "rigidity" needs category |
| `criteriaB.has('b2')` becomes false | `needsBehavior.delete('rigidity')`; the `'transitions'` target is taken back only if the sync added it (`ABA_TARGET_SUPPORT`, §9.2) | 4538 | Reverses the above. Rigidity is derived, not manually entered, so it always follows B2; a hand-ticked transitions target stays |

### 4.5 Confirmed vs suspected diagnosis paths

| `S.diagStatus` | Output behavior |
|---|---|
| `'confirmed'` | Note states diagnosis affirmatively (with a fill-in when criteria are incomplete, §4.3.1). ABA tab eligible. CARD rule fires. |
| `'suspected'` | Note uses differential language ("Concerns consistent with ASD; differential includes..."). ABA tab hidden. Early Steps and FDLRS still fire. |
| `'ruleOut'` | Note documents the evaluation process and negative finding. Most therapy rules don't fire. |

The `diagStatus` field is the master gate for whether the app is documenting a diagnosis versus an evaluation — many other branches read it.

#### 4.5.1 Evaluation-path output on a confirmed diagnosis

The §2 Diagnostic Workup picker (`S.dxEvalPath`, six radios) describes *how* the diagnosis was/will be reached. Its note output is governed by one predicate, `evalPathShows` (in `generateNote()`), used for **both** the section-open test and the per-path content gate so a confirmed diagnosis can never leave a bare `DIAGNOSTIC WORKUP` header:

```js
const dxConfirmed = S.diagStatus === 'confirmed';
const wkSt = evalPathSteps();
const evalPathShows = S.dxEvalPath && (!dxConfirmed
  || S.dxEvalPath === 'certainYoung' || S.dxEvalPath === 'certainOlder'
  || ((S.dxEvalPath === 'uncertainComp' || S.dxEvalPath === 'uncertainADOS') && wkSt.dxDone));
```

| Path | On suspected / rule-out | On **confirmed** |
|---|---|---|
| `certainYoung`, `certainOlder` | shows (neutral "CARS-2 Pathway" heading) | **shows**, reframed: header becomes "Standardized Diagnostic Support", CARS-2 text documents/formalizes severity for the *established* diagnosis |
| `uncertainComp`, `uncertainADOS` | shows | **shows only when the diagnostic step is completed** (§4.5.2; approved 2026-07-16, same rationale as the CARS-2 exception) — the title reframes to "Standardized Diagnostic Support"; still-pending uncertain paths stay suppressed |
| `devOnly` | shows | **suppressed** — profile testing is not diagnostic support |
| `ritaT` | shows (workup block) | suppressed here; RITA-T support instead appears in the clinical-summary sentence (`generateNote()` body, separate from this block) |

Rationale: what survives a confirmed diagnosis is *support documentation* (an instrument, administered, with results), not in-progress workup. Confirmed-case wording is selected via `dxConfirmed` inside the path branches. Locked by the `confirmed-certain-young-evalpath` and `evalpath-all-done-confirmed` golden fixtures.

**Heading language rule (David, 2026-07-17):** the form's certainty labels ("Fairly certain", "Uncertain") are the clinician's decision guide and never appear in note output — note headings name the pathway by its instrument ("CARS-2 Pathway (age < 5)", "Comprehensive Evaluation Pathway", "ADOS-2 Pathway"). The `evalTitle()` helper additionally claims "Standardized Diagnostic Support" on a confirmed note only when the completed result is consistent (or no outcome is recorded / testing still pending severity-formalization); an equivocal or not-consistent result downshifts the heading to the neutral pathway name so the heading never asserts support the data don't back.

#### 4.5.2 Workup completion statuses (`evalPathSteps()`)

The tool is often used at the visit where the workup ordered last time has come back, so every schedulable step carries a completion status. Two role-based state fields cover all six paths — there is no per-path bookkeeping:

| Field | Applies to | Values |
|---|---|---|
| `S.evalProfileStatus` | the DP-4/KBIT-2R step (`devOnly`, `certainOlder`, `uncertainADOS`) | `''` scheduled · `'done'` completed, results reviewed |
| `S.evalDxStatus` | the diagnostic instrument (`certainYoung`/`certainOlder` CARS-2, `uncertainADOS` ADOS-2, `uncertainComp` comprehensive eval) | `''` scheduled/referral placed · `'today'` administered at today's visit (CARS-2 paths only in v1) · `'done'` completed previously |
| `S.evalDxOutcome` | the diagnostic instrument once its status is non-empty | `''` results reviewed (neutral) · `consistent` · `equivocal` · `notConsistent` |

The pure resolver `evalPathSteps()` (top of the generators, exported to the unit lane) maps path + statuses to step roles, completion booleans, and `pendingTesting` — the predicate behind the Family Resources ABA-waitlist wording ("Once testing results are available…" vs immediate sign-up). That ABA-waitlist step appears only when ABA is in the plan, and the CARD step only for a confirmed diagnosis; the Finding Therapies steps are numbered as they print, so the list never skips a number. Behavior rules:

- **`'today'` subsumes the retired `S.cars2Done` checkbox** (removed 2026-07-16). The `''` defaults map 1:1 onto the old `cars2Done === false` behavior, so default-state notes are byte-identical across the fold.
- **Statuses reset on every `dxEvalPath` change or deselect** (`onDxEvalPathChange`, also routed from the age-based path clears in `updateAgeBasedVisibility`). This kills the old stale-`cars2Done` bug, where a hidden leftover checkmark silently flipped the waitlist wording on another path.
- **Completed steps render past-tense** with the outcome register (deliberately mirroring the prior-testing weighting language: consistent → supports the diagnosis; equivocal → "considered in the overall diagnostic formulation"; not consistent → "weighted in the overall diagnostic formulation"); the DP-4/KBIT-2R step never takes an outcome — its line cross-references the profile "documented above" (one home per fact; the profile lives in Patient Profile). Scheduled steps keep their pre-completion prose byte-for-byte.
- **Prompts, never auto-set** (the archetype-preset invariant): profile step completed while `cogProfile` is empty/unknown → amber hint to update Patient Profile; diagnostic outcome `consistent` while still suspected → amber hint to consider Confirmed. Both toggle in `updateSectionHeaders` (`evalProfileDoneHint` / `evalDxSupportHint`); nothing writes `diagStatus` or `cogProfile`.
- **Teacher materials completion** is the same idea on the informant side: `S.teacherMaterialsReturned` (subset of `teacherMaterials`, per-form "Returned and reviewed" toggles revealed under checked forms). The note renders "returned and reviewed" vs "still awaited" lists in fixed form order (the FASD-block convention — not Set click order), and the "Family to provide teacher contact information…" chase line prints only while something is outstanding. Unchecking a request clears its returned mark.
- **Letters never read any of these fields** — locked diff-visibly by `evalpath-all-done-confirmed`, whose `.aba.txt`/`.iep.txt` goldens are byte-identical to `confirmed-asd-school-age`'s.

Test locks: `certainolder-step1-done` (mid-path split rendering, pendingTesting still true), `evalpath-all-done-confirmed` (no scheduling language, immediate-waitlist wording, letters fence), `teacher-materials-partial-return` (two-list rendering + conditional chase line), and the `evalPathSteps` unit-lane block (role mapping, stale-status guards, pendingTesting 1:1 mapping).

### 4.6 What criteria do *not* drive

- ASD severity levels (§3) are orthogonal to criteria — a patient can be Level 3 with 2/3 A and 2/4 B (which would block "complete," but the levels themselves are independent)
- The override system (§7) does not bypass criteria — even with all overrides on `'yes'`, an incomplete `validateCriteria()` still fires the warning banner

### 4.7 Evidence chips (age- and language-adaptive)

Under each criterion's evidence textarea sits a strip of clickable chips (`.ev-obs-chip`). Clicking one appends its text to that criterion's textarea and writes back to `S.ev[k]`. They are a data-entry convenience, not state-changing in any other way.

**Two strips, not one.** Above the content chips sits a **source strip** (`.ev-src-chip`, built from `EV_SRC_LABELS`): clicking a source inserts a `"Label: "` header into the textarea (e.g. `Direct observation: `). The four sources are **Direct observation · Parent report · Record review · Patient self-report**. The first three are always shown; **Patient self-report is age-gated to `adolescent` / `youngAdult`** (council 2026-06-12) — it is clinically primary for later-identified adolescent/adult ASD, where masking makes the patient's own account the only access to some criteria, but meaningless for toddlers and unreliable for younger children (insight into one's own social impact is developmentally limited). The gate lives in `EV_SRC_AGES` (`{self:['adolescent','youngAdult']}`): the build loop tags a gated chip with `data-src-ages`, and `updateEvChips()` toggles any `.ev-src-chip[data-src-ages]` by `S.ageGroup` (ungated sources carry no attribute and stay always-on). No "insufficient alone" guard is attached — `validateCriteria()` already gates a *complete* diagnosis on the criteria structure regardless of source. Self-report stays available on all criteria including **C** (early developmental period); retrospective self-report there is weak but not invalid, left to clinician judgment.

The chip catalog is `EV_CHIPS`, keyed `a1, a2, a3, b1, b2, b3, b4, c, d, e`. Each key holds an object of age-group buckets:

```javascript
a1:{
  base:[ ... ],          // always shown for this criterion
  toddler:[ ... ],
  preschool:[ ... ],
  schoolAge:[ ... ],
  adolescent:[ ... ],
  youngAdult:[ ... ],
  minVerbal:[ ... ]       // optional; preverbal phrasings for older patients
}
```

**Build once, toggle on render.** All chips are created once at `DOMContentLoaded`, each tagged `data-age` (the bucket name) and optionally `data-lang="verbal"`. Visibility is recomputed by `updateEvChips()`, which `render()` calls unconditionally near the top. The build loop also calls `updateEvChips()` immediately after creating the chips so the initial (default-age) filter is applied before any render.

**The two filter axes** (`updateEvChips()`):

| Axis | Rule | Purpose |
|---|---|---|
| Age | show if `data-age` is `base`, equals `S.ageGroup`, or is `minVerbal` *and* `isMinVerbal()` *and* age is schoolAge/adolescent/youngAdult | match phrasing to developmental stage |
| Language | show unless `data-lang === 'verbal'` *and* `isMinVerbal()` | suppress conversation/speech-presupposing chips for nonverbal/single-word patients |

A chip is visible only when **both** axes pass. The `lang:'verbal'` tag is applied to chips whose wording assumes spoken conversation (e.g. A1 "One-sided conversation", A2 "Atypical eye contact in conversation", "Gestures not integrated with speech"). The `minVerbal` bucket is the deliberate counterpart: it carries preverbal phrasings shown *only* for older min-verbal patients, where the suppressed conversational chips would otherwise leave a gap. The suppression (`lang:'verbal'`) and the replacement (`minVerbal` bucket) are gated to the same age range so they stay aligned.

A chip entry is either a plain string or `{t:'text', lang:'verbal'}`. The build loop handles both: `const text = typeof entry==='string' ? entry : entry.t`.

### 4.8 Evidence source chips (`EV_SRC_LABELS`, age-gated self-report)

Above the observation chips sits a separate **source strip** (`.ev-src-chip`), built from `EV_SRC_LABELS` (`autism-ap-builder.html:2267`). Clicking a source chip inserts a `"Label: "` header into that criterion's evidence textarea (e.g. `"Parent report: "`) — a documentation-attribution convenience, distinct from the content chips.

Four sources: **Direct observation · Parent report · Record review · Patient self-report**. The first three are always shown. **Patient self-report is age-gated to `adolescent` + `youngAdult`** via `EV_SRC_AGES = {self:['adolescent','youngAdult']}`: the build tags that chip with `data-src-ages`, and `updateEvChips()` toggles `.ev-src-chip[data-src-ages]` by `S.ageGroup` (the same `updateEvChips()` pass that filters the content chips; ungated source chips carry no `data-src-ages` and stay always-on). It is available on **all criteria including C** (a patient's retrospective account of early development is weak but not invalid — clinician judgment governs). No "insufficient alone" guard is attached: `validateCriteria()` already gates a *complete* diagnosis on the criteria structure regardless of source. Council-ratified 2026-06-12 (self-report is clinically primary for later-identified adolescent/adult ASD, where masking makes the patient's own account the only access to some criteria; meaningless/unreliable below adolescence).

---

## 5. Output tab visibility

Three output tabs sit at the top of the right-hand panel. Their visibility is recomputed on every `render()`. When a tab disappears while the user was viewing it, the active tab falls back to the A&P note.

### 5.1 Tab gates

| Tab | DOM id | Gate | Line |
|---|---|---|---|
| A&P Note | `tabNote` | always visible | — |
| ABA Letter | `tabABA` | `abaLetterEligible()` = `S.diagStatus === 'confirmed' && referralIncluded('aba')` | next to `resolveOv()` |
| IEP Letter | `tabIEP` | `iepLetterEligible()` = `S.schoolDoc !== '' && isPartBAge()` | next to `resolveOv()` |
| PCP Recs | `tabPCP` | always visible; shows an empty-state message until a selection produces a row (§13) | — |

Each predicate is the **single** gate for its letter: `render()` (tab visibility and the fallback below), both generators (`generateABALetter` / `generateABALetterPlain`, `generateIEPLetterHTML` / `generateIEPLetterPlain`) and the copy handler all call it. They used to spell the condition out separately, and the copies drifted — the ABA generators checked only `diagStatus`, so an ABA referral overridden to `'no'` hid the tab but still produced a full letter. The `referralIncluded('aba')` inside `abaLetterEligible()` is the same resolution layer described in [§7](#7-therapy-recommendations--override-system); the ABA parameters section in the form still keys off that inclusion alone (it is form input, not letter output).

### 5.2 The ABA hard gate

The ABA letter requires `diagStatus === 'confirmed'` **and** the ABA referral resolved as included (auto rule or a `'yes'` override; a `'no'` override suppresses the letter as well as the tab, pinned by the `override-suppress-and-force` fixture's empty `aba` golden). There is no way to render the letter for a suspected diagnosis — the clinician would have to first confirm. This is intentional: the letter is a medical-necessity attestation, and writing one without a confirmed diagnosis would be clinically inappropriate. The override system can force `abaIncluded` to true, but it cannot bypass the diagnosis check.

### 5.3 The IEP hard gates

The IEP letter is hidden when:
- `schoolDoc === ''` (the clinician hasn't indicated whether/where the patient is enrolled) — no school context to write to
- `ageGroup === 'toddler'` — toddlers receive Part C (Early Steps) services, not IEPs (Part B starts at age 3); writing an IEP letter for a toddler would direct services to the wrong system

### 5.4 Fallback behavior

If a previously-active tab hides, `render()` switches to the A&P note tab automatically (`autism-ap-builder.html:3933–3935`, `:3941`):

```javascript
if (!abaLetterEligible() && S.previewMode === 'aba') {
  S.previewMode = 'note';
  setPreviewMode('note');
  return;
}
```

This prevents a confusing state where the user is "on" a tab that no longer exists.

**Clear All** does not go through this fallback: it resets `S.previewMode` to `'note'` with the rest of `S`, so the checks above never fire. `clearAll()` therefore ends with `setPreviewMode('note')` itself, which moves the tab buttons and sticky copy bars to the note and renders. Without it the ABA/IEP tab button and copy bar stayed active over a note preview.

---

## 6. Comorbidity cascade

`S.comorbid` is a Set of comorbidity keys. Each key triggers up to three downstream consequences: (a) appearance in the A&P note's co-occurring conditions list with the appropriate ICD-10 code, (b) IEP-letter prose customized for educational impact, and (c) firing of therapy/referral rules from §7. The cascade is intentional — adding a comorbidity is a single click that produces a full coordinated documentation cascade.

A second Set, `S.comorbidInPlan`, filters which comorbidities appear in the Plan section's per-problem breakdown versus only in the Assessment list. This lets the clinician acknowledge a comorbidity without committing to a plan in this visit.

### 6.1 Comorbidity reference table

| Key | ICD-10 | A&P language | IEP language emphasis | Rules fired |
|---|---|---|---|---|
| `adhd_combined` | F90.2 | "ADHD, combined presentation" | Executive function / attention accommodations | `ruleQBTest` |
| `adhd_inattentive` | F90.0 | "ADHD, predominantly inattentive" | Same as above | `ruleQBTest` |
| `adhd_hyperactive` | F90.1 | "ADHD, predominantly hyperactive/impulsive" | Same as above | `ruleQBTest` |
| `adhd_suspected` | Z03.89 | "ADHD, suspected — under evaluation" | "Pending ADHD evaluation" | `ruleQBTest` |
| `anxiety` | F41.x | "Anxiety disorder" | CBT recs, calm space, gradual exposure | `rulePsychotherapy`, `rulePCIT` |
| `depression` | F32.x | "Depressive disorder" + suicide-risk note if `depressionSafety` set | Behavioral activation, mood-support accoms | `rulePsychotherapy` |
| `ocd` | F42.x | "Obsessive-compulsive disorder" | ERP/CBT; ritual accommodation | `rulePsychiatry`, `rulePsychotherapy` |
| `trauma` | (clinical narrative) | Trauma-informed approach noted in A&P | **Gated by `traumaIncludeInIEP`** — default omitted from IEP letter to protect educational record | (referral to trauma-informed therapy) |
| `ld_reading` | F81.0 | "Specific learning disorder, reading (dyslexia)" | TTS, audiobooks, extended time | — |
| `ld_math` | F81.2 | "Specific learning disorder, mathematics" | Calculator, manipulatives, graph paper | — |
| `ld_written` | F81.81 | "Specific learning disorder, written expression" | Speech-to-text, keyboarding, extended time | — |
| `ld_suspected` | Z03.89 | "Suspected SLD — pending psychoed evaluation" | Interim extended time + chunking | — |
| `language_disorder` | F80.x | "Language disorder" (distinct from ASD pragmatics) | SLP services noted as required | `ruleSLP` |
| `dcd` | F82 | "Developmental Coordination Disorder" | Handwriting/fine motor focus, OT services | `ruleOT`, `rulePT` |
| `epilepsy` | G40.x | "Epilepsy / seizure disorder" | Seizure protocol, post-ictal accoms | `ruleNeurology` |
| `sleep_disorder` | G47.x | "Sleep disorder" | Fatigue accoms | `ruleSleepRef` (only if `sleepStudy` also set) |
| `arfid` | F50.82 | "ARFID" | Mealtime accoms (safe foods, no pressure) | `ruleGI` |
| `arfid_suspected` | Z03.89 | "ARFID (suspected) — eval pending" | (same, interim) | `ruleGI` |
| `pfd_acute` | R63.30 | "Pediatric Feeding Disorder, acute" | Feeding therapy coordination | `ruleGI` |
| `pfd_chronic` | R63.31 | "Pediatric Feeding Disorder, chronic" | Oral-motor / dysphagia protocols | `ruleGI` |
| `pfd_suspected` | Z03.89 | "PFD (suspected)" | Own "Feeding (evaluation pending)" accommodation, not the confirmed wording; impact line asserts nothing as established | `ruleGI` |
| `gi` | various (K59 etc.) | "Gastrointestinal concerns" | GI/dietitian referral; behavioral feeding support | `ruleGI` |
| `catatonia` | F06.1 | Listed in specifiers + comorbidities | Named without the ICD code; "Catatonia" impact line (not willful, do not press, same-day notice). No accommodation line | — |
| `catatonia_history` | F06.1 (by history) | Listed in specifiers | **Not in the IEP letter at all** (no name, no line, no on-screen reminder; maintainer decision 2026-12-29). Stays in the A&P note and the primary care list (`tCatatonia`) | — |

### 6.2 Mutex and auto-population

| Rule | Line | Behavior |
|---|---|---|
| LD confirmed-domain ↔ `ld_suspected` mutex | 4764–4768 | Selecting any of `ld_reading/math/written` clears `ld_suspected` and vice versa — can't be both certain and uncertain |
| Echolalic chip → criterion B1 | 4090–4098 | Toggles `criteriaB.add('b1')` and pre-fills `ev.b1` |
| Trauma comorbid → IEP opt-in checkbox revealed | 4771 | Setting `comorbid.add('trauma')` reveals the `traumaIncludeInIEP` checkbox; default remains false |

### 6.3 Worked example — adding `adhd_combined` to a patient

Scenario: an 8-year-old patient already documented as confirmed ASD Level 1 (both domains), some social needs. Clinician checks the ADHD comorbidity box and selects "combined presentation."

**Step 1 — State mutation:**

```javascript
S.comorbid.add('adhd_combined');
```

**Step 2 — A&P note effects** (next `render()`):

The co-occurring conditions list now includes *"Attention-Deficit/Hyperactivity Disorder, combined presentation (ICD-10: F90.2)"*. If `comorbidInPlan.has('adhd_combined')`, a Problem-level breakdown appears in the Plan section.

**Step 3 — Therapy rules fire:**

- `rulePsychiatry()` (§7.2): **not** triggered. Since 2026-11-13 a confirmed ADHD, anxiety or depression diagnosis does not refer to psychiatry on its own; this clinic prescribes for them. The referral needs a selected reason (`psychReasons`) or OCD.
- `ruleQBTest()` (§7.2, line 1424): trigger condition `ADHD suspected/confirmed AND age ∈ {schoolAge, adolescent, youngAdult}` is now satisfied → returns `{include: true, ...}`.

Both rules feed through `resolveOv()` (§7.4). Assuming overrides are on `'auto'`, both recommendations now appear in the form's recommendation section.

**Step 4 — ABA letter** (if ABA is also included):

The medical-necessity paragraph's `reasons` array remains unchanged by adding ADHD — `ruleABA` doesn't read `comorbid`. But the functional impairment paragraph (§9.4) may pick up additional domain phrasing if behavior or other needs cascade from clinician follow-up.

**Step 5 — IEP letter** (if visible):

- Diagnosis label paragraph appends ADHD per §10.2.
- Educational impact bullets (§10.6) may add ADHD-specific framing.
- `accomBeh` (§10.8) adds: *extended time, preferential seating, chunked assignments*.

**Step 6 — Removing the comorbidity:**

Unchecking the box removes `'adhd_combined'` from `S.comorbid`. All effects reverse automatically — there is no "stickiness" for comorbidities the way there is for ABA targets. (Comorbidities are facts about the patient; targets are clinician judgments about what to work on.)

### 6.4 The trauma IEP gate

By default, trauma is documented in the medical chart (A&P note) but **not** in the IEP letter. The IEP letter goes into the educational record, which has different privacy and access properties than the medical record. The clinician must explicitly opt in by checking `traumaIncludeInIEP` for trauma to appear in the IEP letter, and a warning banner appears at the top of the IEP letter preview when this is enabled (`autism-ap-builder.html:3636–3638`).

---

## 7. Therapy recommendations & override system

This is the section most likely to need editing as clinical guidelines evolve. Every therapy and referral the tool can recommend goes through the same two-step pipeline: an **automatic rule** computes whether the recommendation *would* fire by default, then a per-recommendation **override** lets the clinician force it on, force it off, or accept the default. The output of that combined decision drives which sections are visible in the form, which tabs appear, and what content lands in the ABA / IEP letters.

### 7.1 The pipeline shape

```mermaid
flowchart LR
    A[Clinician edits S] --> B[render]
    B --> C["ruleX()<br/>returns {include, reasons}"]
    O["S.overrides.x<br/>'auto', 'yes', or 'no'"] --> R
    C --> R{"resolveOv('x', ruleX())"}
    R -->|true| ON[Recommendation IN:<br/>section visible<br/>tab eligible<br/>letter content fires]
    R -->|false| OFF[Recommendation OUT:<br/>section hidden]
```

Every recommendation follows this exact shape — there is no second mechanism. If you understand `ruleX()` and `resolveOv()`, you understand the whole therapy layer.

Callers do not pair keys and rules by hand. `referralIncluded(key)` looks the rule up in `OV_DEFS` and passes it to `resolveOv()`, and `generateNote()`, `render()` and the therapy-status rows all go through it, so a key can never be bound to the wrong rule function. `resolveOv(key, rule)` is called directly only inside `referralIncluded`, in the two note sites that also need the rule object itself (the ABA reasons list and the FDLRS bullet), and in `renderOverrides()`, which needs the rule result separately from the override to colour each pill.

### 7.2 The 18 rules at a glance

| # | Rule | Line | Trigger (simplified) | Override key |
|---|---|---|---|---|
| 1 | `ruleABA` | 1347 | Fires if **any** of: (a) age toddler or preschool; (b) minimally verbal; (c) confirmed ID with `withID` specifier; (d) significant adaptive impairment; (e) `needsBehavior.size > 0`; (f) `safety.size > 0`; (g) ASD Level 2 or 3 in either domain | `aba` |
| 2 | `rulePCIT` | 1361 | Age ∈ {toddler, preschool, schoolAge} AND (behavior needs OR ADHD/anxiety/trauma) | `pcit` |
| 3 | `rulePsychotherapy` | 1370 | Age ∈ {schoolAge, adolescent, youngAdult} AND verbal AND (anxiety/depression/OCD/trauma/emotional reg/boundary) | `psychotherapy` |
| 4 | `ruleSocialSkills` | 1376 | Age ∈ {preschool, schoolAge, adolescent} AND not minimally verbal AND (social needs OR boundary) | `socialSkills` |
| 5 | `ruleSLP` | 1381 | Communication needs OR language disorder OR pragmatic/articulation/echolalic modifiers | `slp` |
| 6 | `ruleOT` | 1388 | Sensory needs OR fine motor needs OR any adaptive need other than community safety OR DCD comorbid | `ot` |
| 7 | `rulePT` | 1389 | Gross motor, hypotonia, or motor-coordination needs OR DCD comorbid OR `gaitFindings().ptIndicated` (§7.10) | `pt` |
| 8 | `ruleGenetics` | 1390 | Confirmed ASD, OR (diagStatus set AND (regression OR confirmed dysmorphism OR congenital anomaly OR either FASD flag §7.9)) | `genetics` |
| 9 | `ruleNeurology` | 1409 | Epilepsy OR focal neuro findings OR seizure concern OR developmental regression OR a gait red flag (§7.10) | `neurology` |
| 10 | `rulePsychiatry` | — | By exception: any `psychReasons` entry (section 5: concern for mania or psychosis; treatment has not worked; aggression or self-injury after an alpha-2 agonist and two first-line antipsychotics have failed; substance use complicating treatment; safety concern), OR OCD (psychiatry OCD clinic). ADHD, anxiety and depression do not refer on their own (attending, 2026-11-12 and 2026-11-13), and neither does aggression or self-injury at any age (attending, 2026-11-20; the old "aggression or self-injury AND age school+" trigger was removed). The note's referral bullet states the reason; a tile forced on with no reason prints a `{reason for referral}` stop | `psychiatry` |
| 11 | `ruleGI` | 1415 | GI comorbid OR feeding OR PFD OR ARFID OR pica OR fecal smearing (only when its medical cause is **not** marked ruled-out via `S.smearWorkup`) | `gi` |
| 12 | `ruleSleepRef` | 1416 | `S.sleepStudy === true` | `sleep_ref` |
| 13 | `ruleAudiology` | 1417 | Hearing screen fail, OR (toddler/preschool AND speech concern), OR either FASD flag (§7.9 — rationale adapts; always a single bullet) | `audiology` |
| 14 | `ruleQBTest` | 1424 | ADHD suspected AND age ∈ {schoolAge, adolescent, youngAdult} | `qbtest` |
| 15 | `ruleEarlySteps` | 1426 | Age = toddler AND diagStatus ∈ {confirmed, suspected} | `earlySteps` |
| 16 | `ruleFDLRS` | 1429 | Age = preschool AND not in public school AND diagStatus ∈ {confirmed, suspected} | `fdlrs` |
| 17 | `ruleEEG` | 1434 | `S.seizureConcern === true` | `eeg` |
| 18 | `ruleCARD` | 1435 | `S.diagStatus === 'confirmed'` | `card` |

Community safety (`needsAdaptive.has('commSafety')`) alone does not trigger `ruleOT`: its supports (supervision, tracking device, medical ID, wandering registry) are family safety counseling, not OT work, matching the school OT decision (council 2026-09-26). The note prints them as a Community Safety bullet in the Safety Counseling section, which `commSafety` opens on its own (gate: `S.safety.size || needsAdaptive.has('commSafety')`; this also lets the stranger-safety line, which requires `commSafety`, always print). The bullet cross-references the ABA section only when `referralIncluded('aba')`; otherwise it names behavioral safety skills training with a behavioral provider (behavior analyst or psychologist). The equipment sub-line drops each item already named elsewhere in the section: the GPS device when `elopement_counsel` is checked (the Elopement/Wandering line names it; the sub-line is then labeled Identification supports and the registry sub-line is skipped too), and the medical ID when `medID` is checked (the Medical ID line names it). The "If I am found" card is named nowhere else and always prints. A "Primary community safety concern(s)" `{specify: ...}` placeholder prints only when none of the elopement/road/water/fire counseling items is checked; when one is, its own bullet above already names the concern. The ABA section's community safety `{Clinician: ...}` reminder points to Safety Counseling for equipment supports.

Each `rule*()` returns `{ include: boolean, reasons: string[] }`. The `reasons` array is consumed downstream by `_abaContent()` to compose the medical-necessity paragraph in the ABA letter — so adding a new trigger condition to `ruleABA` should also append a human-readable reason string.

### 7.3 Rules grouped by category

The 18 rules fall into four natural groups. Each group is documented here in terms of *what clinical signal it cares about* — the table above remains the source of truth for the exact conditions.

**Therapy services (1–7, 11):** What the patient should be doing weekly. ABA is gated on a mix of age, communication ability, and severity. PCIT covers early-childhood behavior-and-attachment work. Psychotherapy is reserved for verbal school-age and older with mental-health comorbidities. Social skills groups span preschool through adolescence but exclude minimally-verbal children (group format requires expressive language). SLP/OT/PT mirror their needs categories directly. GI is comorbidity-driven. When motor coordination/DCD activates both OT and PT, the in-clinic PT block adds an OT/PT co-management line (OT: praxis and fine-motor coordination; PT: gross-motor coordination and postural control) so the dual referral does not read as redundant; it fires only when OT is also active.

**Medical referrals (8–10, 12, 13, 17):** Specialist consultations the PCP should send. Genetics has the broadest trigger surface — any confirmed ASD plus any of several flags. Neurology and EEG both fire on seizure-adjacent findings but are independent rules (EEG can fire without neurology if `seizureConcern` is set in isolation, which is intentional — the EEG itself may resolve the question without a specialist referral). Audiology has a young-child speech-screen branch that's easy to miss.

**Screening / assessment (14):** Currently only QbTest. The age restriction (school-age+) reflects QbTest's normative range, not a clinical preference. If a future screening instrument is added (e.g., a structured anxiety scale), it would belong in this group.

**Florida-specific service navigation (15, 16, 18):** Early Steps is the Part C (0–35 mo) entry point. FDLRS catches preschoolers who aren't yet in the public school system. CARD (Center for Autism and Related Disabilities) is a confirmed-ASD-only resource. These are conditional on Florida geography being implicit — outside-FL clinicians using a future fork would need to disable or remap these.

### 7.4 `resolveOv()` resolution

The override resolver is intentionally tiny:

```javascript
function resolveOv(key, rule) {
  const v = S.overrides[key];
  return v === 'yes' ? true : v === 'no' ? false : rule.include;
}
```

Truth table:

| `S.overrides[key]` | `rule.include` | `resolveOv` returns | Meaning |
|---|---|---|---|
| `'auto'` (default) | `true` | `true` | Default fires, user agrees |
| `'auto'` (default) | `false` | `false` | Default suppresses, user agrees |
| `'yes'` | `true` | `true` | User force-on, redundant with rule |
| `'yes'` | `false` | `true` | User force-on, overriding rule |
| `'no'` | `true` | `false` | User force-off, overriding rule |
| `'no'` | `false` | `false` | User force-off, redundant with rule |

The "redundant" rows aren't dead UI — they're how the clinician records *intent* (e.g., explicitly saying "no, I considered ABA and decided against it for this patient" rather than passively accepting the default).

### 7.5 Override pill UI

Each rule gets a pill in the override panel. The pills are defined in the `OV_DEFS` array (`autism-ap-builder.html:3996–4005`):

```javascript
const OV_DEFS = [
  { key:'aba', label:'ABA', getRule: () => ruleABA() },
  { key:'pcit', label:'PCIT', getRule: () => rulePCIT() },
  // ... 16 more entries
];
```

Each pill cycles through three states when clicked (`cycleOverride(key)`, line 4037–4042):

```
auto  →  yes (force on)  →  no (force off)  →  auto  ...
```

Display states (CSS classes):

| State | Rule says | CSS class | Visual |
|---|---|---|---|
| `auto` | include | `auto-yes` | Soft blue background |
| `auto` | exclude | `auto-no` | Soft gray |
| `yes` | (any) | `ov-yes` | Saturated green — clinician explicitly forced on |
| `no` | (any) | `ov-no` | Dim gray — clinician explicitly suppressed |

The saturation difference between `auto-yes` (default fires) and `ov-yes` (clinician forced) is intentional: at a glance, the clinician can tell *which* recommendations came from the rules and which they overrode.

`cycleOverride(key)` (auto → yes → no → auto) is what the pill click handler calls; there is no separate imperative setter.

### 7.6 Worked example — ABA end-to-end

Scenario: a 4-year-old patient with `S.ageGroup = 'preschool'`, behavior concerns (`S.needsBehavior` contains `'aggression'` and `'tantrums'`), confirmed ASD (`S.diagStatus = 'confirmed'`), ASD Level 2 in social-communication only. No override set yet.

**Step 1 — Rule fires** (`ruleABA`, line 1347):

`S.ageGroup === 'preschool'` matches → pushes `'preschool age group'` to reasons.
`S.needsBehavior.size > 0` matches → pushes `'behavioral support needs'`.
`asdLevel23()` returns true (SC = '2') → pushes `'ASD Level 2 or 3'`.

Result: `{ include: true, reasons: ['preschool age group', 'behavioral support needs', 'ASD Level 2 or 3'] }`

**Step 2 — Override resolves** (`render`, line 3928):

`S.overrides.aba === 'auto'` → `resolveOv` returns `rule.include` → `true`.

**Step 3 — Side effects within `render()`**:

- ABA section in the form is shown (line 3930).
- ABA tab becomes visible (gate: `abaIncluded && S.diagStatus === 'confirmed'` — both true). See [§5](#5-output-tab-visibility).
- `syncABATargetsFromNeeds()` runs and auto-adds targets keyed off the needs Sets — in this case `'reduce_aggression'`, `'reduce_tantrum'`. See [§9](#9-aba-letter-content-rules) for the full mapping.

**Step 4 — Letter content** (`_abaContent`, line 3084):

The `reasons` array surfaces as the medical-necessity paragraph: *"Applied Behavior Analysis is medically necessary given preschool age group, behavioral support needs, and ASD Level 2 or 3."*

Combined-level lookup picks Level 2 narrative (line 3091). Domain filter (line 3102) catches `needsBehavior.size > 0` → adds *"behavioral regulation"* to the functional-impairment paragraph.

**Step 5 — If the clinician clicks the ABA pill once**:

`S.overrides.aba` becomes `'yes'` → `resolveOv` returns `true` regardless of rule. No change in this scenario (already true). But: if the clinician had set ASD Level 1 only and no behavior needs, `ruleABA` would return `include: false`, the section would be hidden — clicking the pill to `'yes'` would force it on, the section would reappear, the letter would render with whatever reasons the rule still managed to produce (possibly an empty array, which the letter handles with a fallback paragraph).

### 7.7 Open questions

These are inconsistencies or vague thresholds surfaced during the source scan. They aren't bugs, but a future reader changing this code should know about them:

1. **Resolved 2026-11-20: `rulePsychiatry` "severe behavior".** The rule used to include `(aggression or self-injury) && ageSchoolPlus`, with "severe" never defined. The attending removed that trigger: psychiatry is brought in for behavior only after an alpha-2 agonist and two first-line antipsychotics have failed, which the clinician states with the `behavior_rx_failure` reason. The rule is now `psychReasons.size || OCD`.

2. **Safety-flag asymmetry between `ruleABA` and `_abaContent`.** `ruleABA` checks `S.safety.size > 0` (line 1356), but the urgency-clause safety flags inside `_abaContent` (lines 3120–3125) are computed from a *different* set of conditions (`hasSIB`, `hasElope`, etc., which combine `needsBehavior` membership with specific `safety` keys). The two lists overlap but aren't identical. A patient could trip `ruleABA` for "safety needs" while the letter's urgency clause stays silent, or vice versa. Probably fine clinically (the letter still mentions safety in the domain list), but worth verifying with a council pass before any refactor.

3. **No documented contract for what `reasons` strings should look like.** They're free-form English. `_abaContent` concatenates them with commas; a future rule author who pushes a sentence-cased string with a trailing period will produce ungrammatical letter output.

### 7.8 Allied-referral tone and the collaborative lead-in

The note's therapy-recommendation sections (ABA, SLP, OT, PT, emitted in `generateNote()`) carry a deliberate register, ratified by council 2026-06-22:

- **One collaborative-deference lead-in prints once**, via the `therapyIntro()` print-once helper, immediately before the **first** therapy section that renders. All seven therapy sections call it at their top (ABA, PCIT, psychotherapy, social skills, SLP, OT, PT), so the lead-in leads whichever renders first and never repeats, even when ABA and the allied therapies are absent and a behavioral/psychological section (e.g. PCIT-only) is all that fires. Its text affirms that the needs and services are *clinically established* (preserving the medical-necessity framing a payer reads) and then defers *assessment detail, treatment selection, and service intensity* to the treating therapist. Do not duplicate it per section, and do not let it read as "provisional / pending" (that is a denial hook). When adding a new therapy-recommendation section, call `therapyIntro()` at its top.
- **Allied-referral prose names the clinical concern (the "what") but does not script the receiving provider's internal practice (the "how").** Name the differential, the affected function, and why the referral matters; defer the assessment tool, treatment method, and care *sequence* to that licensed provider. Concretely: the SLP motor-speech line names CAS as a differential but no longer prescribes a treatment manual; the oral-motor swallowing line flags that an instrumental study "may be warranted prior to" feeding therapy rather than commanding the sequence; the OT visual-perceptual line drops the subtest enumeration. When adding a therapy line, keep the imperative/future-declarative mood ("X will provide", "X is to assess") out of provider-directed text.
- **The fence:** this softening does **not** apply to the ABA medical-necessity paragraph (the `medically necessary given… exceed what school-based supports can address` block) or the ABA letter ([§9](#9-aba-letter-content-rules)). Those address a *payer*, not a colleague, and their assertive register is load-bearing — see the audience-tailoring guardrail in CLAUDE.md. A golden diff inside `_abaContent` or that paragraph from a "tone" edit is a scope leak.
- **Test lock:** `tests/fixtures/referral-tone-allied.mjs` is the only fixture exercising the reframed SLP/OT/oral-motor lines and the lead-in-before-SLP (ABA-absent) path; keep it green when editing this prose.

### 7.9 FASD flags — prenatal alcohol exposure & FASD features

Two independent flags in the Medical & Referral Flags section, under the **"Prenatal exposures"** group separator (named so other exposures can join later; ratified spec 2026-07-16, R6 prose council-ratified same day). Sourced to `[hoyme-2016]` (docs/references.md §8); the note attributes the organization (NIAAA), never the lead author.

**Form and state.** `prenatalAlcohol` ("Clinically significant prenatal alcohol exposure documented") reveals a sub-options row (the `socialWorkReasons` pattern) with the `paeEvidence` Set — one checkbox per NIAAA evidence category: `quantityFrequency`, `socialLegal`, `intoxicationTesting`, `biomarkers`, `screenPositive`. A field hint above the reveal states the NIAAA operational threshold (6+ drinks/week for 2+ weeks, or 3+ drinks per occasion on 2+ occasions, or any one other evidence category — wording approved by David 2026-07-16, sourced to `[hoyme-2016]` Table 2). Checking `quantityFrequency` reveals three **optional** id-bound selects (the `ados2ModuleSel` pattern) writing `paeQuantity` / `paeFrequency` / `paeTiming`. An optional `paeDetail` textarea carries the standard PHI hint (category-level only; no names, dates, or jurisdictions — the PHI-free constraint applies to the maternal history too). `fasdFeatures` ("Features concerning for FASD on exam/history") is settable with or without documented exposure; checking it reveals the **optional** `fasdDomains` sub-select — the four Hoyme/NIAAA diagnostic domains (`facial`, `growth`, `brain`, `neurobehavioral`). Unchecking either parent flag resets its whole sub-tree; all reveal rows and fields are covered in `clearAll`.

**The relocated pattern-teaching hint (council-ratified).** The clinician-education content — at the group level, FASD tends to spare nonverbal communication (DSM-5 A2) and non-sensory restricted/repetitive behaviors — lives ONLY in the `fasdFeatures` field hint, never in per-patient note prose. It guides the flagging decision without being quotable against any individual patient. Do not move it into an output generator.

**Note output — the FASD Considerations block.** Either flag ORs into `hasDxWorkup`, so the block renders inside DIAGNOSTIC WORKUP & NEXT STEPS (the `onlyPriorTesting` / `onlySuspectedIDWorkup` title predicates exclude the FASD flags so section titles stay honest). Contents, in order:

1. **Exposure line (R4):** "Clinically significant prenatal alcohol exposure documented per NIAAA consensus guidelines, via: [category phrases, comma-joined]." Categories iterate in fixed form order (not Set insertion order) so prose is click-order-stable; `quantityFrequency` folds the three pattern-detail selections into a parenthetical; `paeDetail` appends as its own sentence.
2. **Features line** when `fasdFeatures` is set; selected `fasdDomains` append "in the following domains: …" in fixed Hoyme-domain order (facial, growth, brain, neurobehavioral). The domains enrich this line ONLY — R6 prose, the genetics rationale, and all referral wiring are unchanged by domain selection (David's call, 2026-07-16: no re-council needed because the ratified prose is untouched).
3. **Differential prose (R6, council-ratified 2026-07-16, amended same day):**
   - **Not confirmed** → parallel-tracks paragraph: FASD is in the differential, evaluated in parallel; conditions can co-occur; neither evaluation replaces the other. No comparative pattern claims.
   - **Confirmed** → anchor: diagnosis established per the DSM-5 criteria documented above; [adaptive subject] warrants/warrant additional evaluation for possible co-occurring FASD; separate diagnostic question, does not alter the autism diagnosis or its services. The subject phrase AND verb adapt to which flag(s) fired ("exposure … warrants" is singular; "findings … warrant" is plural).
   - **Anchor and incomplete criteria (2026-11-14, wording unchanged):** "documented above" is true once the clinical summary's criteria fill-in is answered (§4.3.1); with incomplete criteria the summary no longer claims full criteria above it. Follow-up + FASD flags + no criteria ticked (the summary then cites the earlier diagnosis) is referred to this council's deferred list.
   - **Confirmed + criteria gate** → the evidentiary sentence ("Notably, the documented presentation includes deficits in nonverbal communicative behaviors and restricted, repetitive behaviors beyond the sensory domain…") prints **only when `criteriaA` has `a2` AND `criteriaB` has at least one of `b1`/`b2`/`b3`**. The sentence asserts only what the note itself documents; when the gate fails (in practice: a documentation gap, since any complete B set includes a non-sensory criterion), it stays silent rather than handing a reviewer the weak spot of a thinly documented presentation. This is the **single ratified exception** to the no-criteria-aware-differential-prose rule; anything beyond it is deferred.

**Referral wiring.**

- **Genetics** — either flag joins `ruleGenetics`'s flag arm (FASD diagnosis requires excluding genetic phenocopies). The referral bullet gains a `gxParts` clause ("a clinical picture concerning for fetal alcohol spectrum disorder"), the flags join `hasAnyGxFlag` (so the lead sentence claims clinical findings honestly), and a dedicated continuation line carries the phenocopy-exclusion rationale with NIAAA attribution. No new superscript — the two existing genetics citations are untouched.
- **Audiology** — either flag joins `ruleAudiology`, which now exposes `{include, base, fasd}` so the single bullet adapts: FASD-only trigger → FASD-workup rationale; base trigger only → the pre-existing text unchanged (byte-stable non-FASD notes); both → base text plus "also serves the FASD workup; no separate referral is needed." One bullet always — dedup with `hearingScreenFail` is by construction.
- **Ophthalmology** — fires **only when BOTH flags are set**: a plain plan line for a dilated eye examination per FASD workup guidance. Deliberately NOT an override rule (no `OV_DEFS` entry, no `S.overrides` key) — the invariants lane's override-registry parity is untouched. It has its own term in the MEDICAL REFERRALS section-open gate.
- **The Florida Center for Early Childhood (FASD Clinic)** — either flag emits a FAMILY RESOURCES line (a family *self*-referral, hence not Medical Referrals): the only FASD-specific diagnostic clinic in Florida; telehealth statewide (confirmed by David 2026-07-16); thefloridacenter.org. Tone per §7.8: name the resource, defer the process.

**The letter fence.** FASD content never reaches the ABA or IEP letters — differential language in the payer-facing medical-necessity register is a denial hook (same fence as §7.8). This is diff-visible in the repo: `tests/fixtures/fasd-both-flags-confirmed.mjs` composes `confirmed-asd-school-age`'s exact state plus the flags, so its `.aba.txt` and `.iep.txt` goldens must remain **byte-identical** to `confirmed-asd-school-age`'s.

**Social-work reason.** `fasd_support` ("FASD family resources") is a manual `socialWorkReasons` entry — checking a FASD flag never auto-checks social work. It lives in all three SW parity tables the invariants lane guards (`SW_REASON_LABELS`, the note's `swLbls` copy, the HTML checkboxes).

**Test lock:** `fasd-both-flags-confirmed` (full wiring, R6b + R6c firing, letter fence, enriched features line, `fasd_support` reason), `fasd-features-only-suspected` (exposure-independent path, R6a, no ophthalmology, domain-less features line), `fasd-exposure-confirmed-a2-gap` (R6c gate staying silent on an a2 documentation gap).

**Deferred (P2, ratified spec):** FASD comorbid rows (Q86.0 / ND-PAE) once a receiving evaluation returns; criteria-aware prose beyond the R6c gate; other prenatal exposure flags under the same group separator. (The former P1 items — domain sub-select, threshold hint, `fasd_support` — shipped 2026-07-16.)

### 7.10 Toe walking & gait

**Form and state.** Two parent-reported boxes in §4 Motor: `toeWalk` ("Persistent toe walking") and `gait` ("Gait concerns: frequent falls, tripping, or unusual walking pattern"). Either one reveals the **Gait exam** group in Medical & Referral Flags (`#gaitExamRow`, Set `S.gaitExam`). `updateGaitExamVisibility()` runs on every `render()` and hides the group and clears the Set when neither box is checked; it is recompute-style (like `updateAgeBasedVisibility`) because the group has two parents and presets/Clear All write `S` without change events. `gaitExamRow` is in `clearAll`'s hidden-row list.

**One owner.** `gaitFindings()` (next to `rulePT`) derives every gait decision, and exam findings count only while a gait box is checked, so a stale `S.gaitExam` cannot reach output. Fields: `active`, `toeWalk`, `gait`, `contracture`, `impact`, `redFlags` (from `GAIT_RED_FLAGS`), `ptIndicated` (`gait` OR contracture OR impact), `needsNeuro` (any red flag), `needsMRI` (UMN signs), `ckWeakness` (LMN signs) and `ckTone` (hypotonia with a gait box) with `needsCK` their OR, `findings` (checked exam items in display order), `observeOnly`, and the watch-only path fields `notAssessed`, `heelsFlat`, `familyPT` (family requests PT after counseling; counts whenever PT is not already indicated, so a red-flag child sent to neurology still gets the outpatient PT line), `ptMeasure` (not assessed and heels never seen flat; `notAssessed` is ignored when `contracture` is checked, since the ankle was examined), and `outpatientPT` (their OR). `outpatientPT` feeds `rulePT` only; it never sets `ptIndicated`, so it never reaches the `pt_school` sync, the IEP letter, the clinical summary, or the ruled-out letter. `GAIT_FINDING_LABELS` (one wording per finding, shared by the problem block and the neurology clause) and `GAIT_REFS` sit beside it.

| Decision | Rule | Source |
|---|---|---|
| Observe, offer, record, recheck | toe walking with no contracture, impact, or red flag. Prints "does not require treatment", the consensus offer to neurodivergent children (may persist or return; very low certainty), the family's decision (`familyPT` checkbox → outpatient PT line; otherwise a `{offered, family declined / offered, family undecided / not discussed today}` fill-in), and a recheck timed by the clinician's Return to Clinic interval (blank or "as needed" → next well visit with `{primary care or this clinic}`, no later than 12 months). `notAssessed` swaps the first line for "contracture is not excluded" (or "unlikely but not excluded" with `heelsFlat`); `ptMeasure` prints outpatient PT to measure range. The PT section prints an outpatient-evaluation line with no PE/playground goal when this is the only PT driver | `[gelfer-2024]` (no treatment; offer to neurodiverse children), `[leyden-2019]`, `[caserta-cochrane-2019]`; council 2026-10-31 |
| PT | `ptIndicated` → `rulePT`, PT targeting list, `pt_school` sync | `[gelfer-2024]`; evidence for treatments rated low certainty `[caserta-cochrane-2019]` |
| Orthopaedics | contracture: wording only ("if the ankle does not reach neutral after a course of PT, or toe walking persists"), no referral line or override key | `[gelfer-2024]`, `[van-kuijk-2014]` |
| Neurology | any red flag → `ruleNeurology` and a gait clause in the neurology bullet (with MRI / CK suffixes) | `[haynes-2018]` (contracture alone is not predictive) |
| MRI | UMN signs, deferred to neurology | `[noritz-2013]` |
| CK | LMN signs → "recommended"; hypotonia with a gait box and no LMN signs → "reasonable"; never routine | `[gelfer-2024]` (not needed at primary assessment), `[noritz-2013]`, `[ciafaloni-2009]` |

**Note.** A problem block after the DCD block: "Persistent Toe Walking (R26.89)" when `toeWalk`, else "Gait Abnormality (R26.89)". No plan pill (not a comorbid key). Assessment cites `[gelfer-2024]`, `[barrow-2011]`, `[leyden-2019]`; when `S.ev.b1` text mentions toe walking (the B1 evidence chip), a sentence names both readings (feature of the autism profile vs musculoskeletal/neurologic) without asserting either. That match is on free text, so an edited chip drops the sentence. The "Examination and history" line lists the checked findings and ends with a `{specify the findings present}` placeholder (each label groups several findings); with none checked it is a `{...}` documentation prompt. Superscripts are comma-separated. References are numbered in order of first use and printed as "References (gait):". The motor needs line, PT targeting list, and the note's school motor-accommodation line also learn the gait keys; the accommodation line, the IEP motor impact/accommodation lines, the IEP toe-walking PT goal, the clinical summary's "motor development", and the ruled-out letter's motor concern and related-services domain all count gait only when `ptIndicated` (observation-only toe walking has no school impact). School supports print in the school section, not in the problem block.

**ABA fence.** `hasCoreMotor()` replaces `needsMotor.size` in the note's ABA medical-necessity reasons and the ABA letter's domain list, so gait boxes alone never add a motor line to ABA output. Locked by `gait-falls-aba-fence`.

**Test lock:** goldens `toewalk-idiopathic-preschool` (observation path, B1 sentence), `toewalk-contracture-school` (PT, recurrence counseling, orthopaedics wording, IEP goal), `toewalk-red-flags-ck` (neurology clause, MRI, CK, CP sentence), `gait-falls-aba-fence` (gait-only title, ABA fence, IEP), `toewalk-family-pt-pcp` (family request, primary-care recheck, IEP fence), `toewalk-not-assessed` (measurement PT), the invariants-lane D3 check (every finding checkbox has a `GAIT_FINDING_LABELS` entry, and `GAIT_RED_FLAGS` is a subset), and `forced-pt-no-motor` (the PT targeting fallback, "gross motor function and mobility", when PT is forced on with no motor need); unit lane `gait:` cases for every `gaitFindings()` branch and the `pt_school` sync.

### 7.11 Labs & studies ordered

**Form and state.** A free-text box (`#labsOrderedField`, string `S.labsOrdered`) in Medical & Referral Flags, directly under the Work-up & referrals checkboxes, with the standard PHI hint (no names, MRNs, dates, or result values; no curly braces). Clear All empties it with the other textareas; presets never write it. It adds "Labs" to the section header summary when non-blank. Note-only: it never reaches the ABA or IEP letter.

**Parsing (`parseLabGroups`).** Labs are often ordered in clusters for one question, so the unit of output is a group, not a test. Blank lines split the text into blocks. A block of two or more lines whose first line ends in a colon is a group: that line (colon dropped) is the reason, the remaining lines are its tests. Every other line is an item of its own, so a one-line "Hypotonia: CK" or a bare "Vitamin D" prints as typed. Each line is trimmed and a leading pasted list marker (`-`, `*`, `•`, `·` followed by a space) is dropped; nothing else is reworded, so a forgotten colon degrades to one bullet per line in the order typed. This is deliberately free text over structured rows (the same reasoning as §10.6): one box takes both typing and an Epic paste.

**Note.** When at least one item parses, a numbered plan section `LABS & STUDIES ORDERED` prints after MEDICAL REFERRALS and before SAFETY COUNSELING. Each group or item is a `  • ` bullet; a group's tests follow on 6-space continuation lines, which the rich renderer keeps inside the bullet (stacked layout, chosen by David over a one-line "reason: test, test" join). A blank box prints nothing, so notes without it are byte-stable.

**Overlap warnings (`labOrderOverlap` → `updateLabWarnings`).** Tool-only amber lines under the box (`#labsWarnings`, a polite live region rewritten only when its text changes); they never alter the note, and both the typed line and the note's own line print. Keyword matching is advisory, covering common names only.

| Warning | Fires when |
|---|---|
| Genetics | the genetics referral prints (`referralIncluded('genetics')`) and the text names a genetic test (`LAB_GENETIC_RE`: microarray/chromosome/CMA, Fragile X/FMR1, exome/genome sequencing, WES/WGS, karyotype, "genetic test"). The genetics paragraph says the clinic defers genetic draws, so the two would disagree; the clinician edits one |
| Already in the note | the text names a test the note writes on its own: EEG (`eeg` referral), sleep study/PSG (`sleep_ref`), audiology/ABR/OAE (`audiology`), ophthalmology/eye exam (both FASD flags), CK (`gaitFindings().needsCK`), MRI (`gaitFindings().needsMRI`) |

**Test lock:** golden `labs-studies-ordered` (a group with pasted markers and extra blank lines, a one-line entry, a standalone item, and the section number ahead of Safety with genetics on); unit lane `parseLabGroups:` and `labOrderOverlap:` cases.

---

## 8. Pronoun & verb agreement

Clinical prose generators have to handle three pronoun cases (`he`, `she`, singular `they`) plus a noun-phrase fallback. The handling is a quiet correctness frontier — singular `they` takes plural verb forms, which English doesn't otherwise mark, and a missed conjugation produces "they has" instead of "they have." The fix is a small set of helper functions every prose generator must use.

### 8.1 `getPron()` — pronoun resolution

`autism-ap-builder.html:1267–1276`:

```javascript
function getPron() {
  const m = {
    he:   {subj:'he',   obj:'him',  poss:'his',   refl:'himself',   cap:'He'},
    she:  {subj:'she',  obj:'her',  poss:'her',   refl:'herself',   cap:'She'},
    they: {subj:'they', obj:'them', poss:'their', refl:'themselves', cap:'They'}
  };
  if (m[S.pronouns]) return m[S.pronouns];
  // Fallback for unspecified
  const n = ['adolescent','youngAdult'].includes(S.ageGroup) ? 'the individual' : 'the child';
  return { subj:n, obj:n, poss:n+"'s", refl:n+'self', cap:n[0].toUpperCase()+n.slice(1) };
}
```

| `S.pronouns` | `S.ageGroup` | `subj` | `cap` | `poss` |
|---|---|---|---|---|
| `'he'` | any | `he` | `He` | `his` |
| `'she'` | any | `she` | `She` | `her` |
| `'they'` | any | `they` | `They` | `their` |
| `''` | adolescent/youngAdult | `the individual` | `The individual` | `the individual's` |
| `''` | other | `the child` | `The child` | `the child's` |

The `cap` field is the sentence-opening capitalized form. Callers use it at sentence starts and `subj` mid-sentence.

### 8.2 `v3()` — verb conjugation for singular `they`

`autism-ap-builder.html:1303–1312`:

```javascript
function v3(w) {
  if (S.pronouns !== 'they') return w;
  if (!(w in V3_MAP)) console.warn('v3(): verb "' + w + '" not in V3_MAP...');
  return V3_MAP[w] || w;
}
```

Use it like: ``${pr.cap} ${v3('demonstrates')} ...`` → "He demonstrates..." or "They demonstrate..." (he/she/it 3rd-person singular form for he/she, bare form for they).

**`V3_MAP` entries (`autism-ap-builder.html:1296–1302`):**

| Singular | Bare (`they` form) |
|---|---|
| is | are |
| has | have |
| was | were |
| does | do |
| presents | present |
| carries | carry |
| demonstrates | demonstrate |
| shows | show |
| exhibits | exhibit |
| meets | meet |
| experiences | experience |
| engages | engage |
| communicates | communicate |
| uses | use |

**Adding new verbs:** edit `V3_MAP` directly, then grep the codebase for the new verb and wrap each `getPron()`-derived call with `v3()`. There is no automated check.

### 8.3 `aOr()` — article elision

`autism-ap-builder.html:1316`:

```javascript
function aOr(n) { return /^[aeiouAEIOU]/.test((n||'').trim()) ? 'an '+n : 'a '+n; }
```

`aOr('adolescent')` → `"an adolescent"`; `aOr('toddler')` → `"a toddler"`.

This is a first-letter heuristic and **does not** correctly handle silent-h words (`"an hour"`) or u-sounds-like-y (`"a unicorn"`). Both are rare in clinical prose; flag in code review if either ever appears in generated output.

### 8.4 WARY: silent fallback risk in `v3()`

`autism-ap-builder.html:1305` carries a `// WARY:` comment. The risk is structural:

> A new prose generator added by a future contributor — or by a code-generating tool — may use a verb not in `V3_MAP`. The `console.warn` fires, but clinicians don't open the browser console. The patient with `pronouns: 'they'` will see ungrammatical text in their note ("they has," "they presents"), and nobody will know unless the clinician spots it.

**Mitigations currently in place:**

1. The `// WARY:` comment marks the silent-fallback line so a code reviewer notices it
2. `docs/audits/verb-agreement.md` (per CLAUDE.md) documents an audit procedure to run when prose content is added
3. The console warning at least flags the issue during dev/testing

**Mitigations not in place but worth considering:**

- A startup-time scan of all prose-generating functions for finite verbs not in `V3_MAP` (would catch new generators)
- A visible-in-UI warning when `pronouns === 'they'` and any prose generator hits an unmapped verb (would catch missed wraps)

### 8.5 Verb agreement audit procedure

Per CLAUDE.md, when prose content is added or modified:

1. Set `S.pronouns = 'they'` in a manual test
2. Set every other state field that could trigger prose generation
3. Read the generated A&P note, ABA letter, and IEP letter
4. Watch for any verb following `they` that ends in `-s` — that's the bug pattern
5. Wrap the missing verb's call with `v3()` and add it to `V3_MAP` if needed

The procedure is in [docs/audits/verb-agreement.md](audits/verb-agreement.md).

---

## 9. ABA letter content rules

The ABA letter is the highest-stakes piece of generated content — it serves as a medical-necessity attestation that insurers use to authorize Applied Behavior Analysis services, often at 20–40+ hours per week. Errors of *over-inclusion* dilute clinical credibility; errors of *under-inclusion* result in service denials. This section documents every branch that shapes the letter's content.

The whole letter is built by `_abaContent()` (`autism-ap-builder.html:3084`), which returns a structured object consumed by both `generateABALetter()` (HTML) and `generateABALetterPlain()` (text for copy).

### 9.1 Hard gate — confirmed diagnosis only

`autism-ap-builder.html:3228–3229`:

```javascript
function generateABALetter(isPreview = false) {
  if (S.diagStatus !== 'confirmed') {
    return isPreview ? '<div...>ABA Letter requires confirmed ASD</div>' : '';
  }
  ...
}
```

The letter does not render for suspected or rule-out evaluations, regardless of override state, and it does not render when the ABA referral is overridden to `'no'` (`abaLetterEligible()`). See [§5.2](#52-the-aba-hard-gate).

### 9.2 ABA target population — `syncABATargetsFromNeeds()`

`syncABATargetsFromNeeds()` is the engine that populates `S.abaTargets` from the rest of state. It runs from every checkbox and radio change handler, from a Template restore (`applySelectionState` with `rederive`), and from the three criteria shortcuts that change B without a checkbox event: "Check all criteria" (`dsmCheckAll`), "Clear all criteria" (`dsmClearAll`), and the echolalic language chip (`toggleMod`, which ticks B1). Before 2026-11-14 those three did not run it, so their targets appeared or lingered until the next ordinary click.

**Add-only design, with one narrow take-back.** Each candidate target is checked against the current `abaTargets` Set; if already present, the function skips it. If absent and the trigger condition holds, it adds, and records the key in `S.abaTargetsAuto` (the targets the sync added itself). Otherwise the sync removes nothing: a target the clinician ticked, a preset ticked, or a Full restore brought back stays until the clinician unticks it.

**Why add-only?** When a clinician curates the target list (perhaps removing a target the sync added because it doesn't apply to this patient's specific situation), reopening a needs checkbox that originally triggered the target should *not* silently resurrect it. The clinician's curation reflects judgment the sync function cannot replicate. The trade-off: a clinician who *wants* to reset has to manually uncheck each unwanted target. (Known gap, left as is: unticking a sync-added target while its trigger is still ticked is undone at once, because the change handler re-runs the sync; there is no ABA equivalent of `schoolSvcManualOff`.)

**The take-back (`ABA_TARGET_SUPPORT`, maintainer decision 2026-11-14).** Two targets are added from DSM-5 B criteria, which clinicians commonly tick in bulk with "Check all criteria" and then untick where they do not apply. Without a take-back, an unticked B1 or B2 left its target behind, and the note's target rationale then claimed support the criteria table contradicted. `ABA_TARGET_SUPPORT` names each such target with its support:

| Target | Supported while |
|---|---|
| `reduce_stereotypy` | `criteriaB.has('b1') \|\| needsBehavior.has('vocalDisruption')` |
| `transitions` | `criteriaB.has('b2')` |

After all the add rules, the sync unticks a target in this table **only if** it is in `S.abaTargetsAuto` **and** its support is gone. The add rules for these two targets read the same predicates, so adding and taking back cannot disagree. A clinician's own tick or untick of a target checkbox removes it from `S.abaTargetsAuto` (the change handler's Set branch), so a target the clinician has touched is never taken back. `S.abaTargetsAuto` is in `SEL_VIEW`, not `SEL_FIELDS`: it has no control and is never exported. After a Full restore it is empty, so every restored target counts as hand-ticked (the safe direction); a Template restore re-runs the sync and rebuilds it. `clearAll()` resets it through `initialState()`. The invariants lane checks that every `ABA_TARGET_SUPPORT` key is a real target checkbox.

**Rigidity** (the derived need, not a target):

```javascript
if (!S.criteriaB.has('b2')) S.needsBehavior.delete('rigidity');
```

If `criteriaB.has('b2')` becomes false, `'rigidity'` is removed from `needsBehavior`. Rigidity is *derived* from B2 rather than manually entered (it has no checkbox), so it always follows B2. The `transitions` target follows B2 only through the take-back above: when the sync added it, and never when the clinician ticked it.

**Target population table** (`autism-ap-builder.html:5952–5985`):

| Target | Auto-added when |
|---|---|
| `reduce_elopement` | `needsBehavior.has('elopement') \|\| safety.has('elopement_counsel')` |
| `reduce_sib` | `needsBehavior.has('sib') \|\| safety.has('sib_safety_counsel')` |
| `reduce_aggression` | `needsBehavior.has('aggression') \|\| needsBehavior.has('property')` |
| `reduce_tantrum` | `needsBehavior.has('tantrums') \|\| S.behavFreq.emotionalReg === true` |
| `instructional_control` | `needsBehavior.has('noncompliance')` — skill-acquisition target (cooperation / following directions), **not** a "compliance" reduction (neurodiversity-affirming framing). Added council 2026-06-02 (§4 review Unit 1); previously `noncompliance` had **no** target and wrongly fed `reduce_stereotypy` via the catch-all below. |
| `play` | `needsSocial.has('play') \|\| needsSocial.has('peer')` |
| `functional_comm` | `needsComm.has('expressive') \|\| needsComm.has('receptive') \|\| needsComm.has('functional_aac')` |
| `safety_skills` | `needsAdaptive.has('commSafety') \|\| needsAdaptive.has('commIndependence')` |
| `menstrual_care` | `needsAdaptive.has('menstrualCare')` |
| `academics` | `S.academic === true && isYoung()` — **toddler/preschool only** (school-age academics belong to IDEA/FAPE, not ABA). For school-age and up, the academic *concern* instead routes to the `psychoed` school eval — see [§10.15](#1015-psychoeducational-evaluation-auto-recommendation) |
| `joint_attention` + `imitation` | `isYoung() && (needsSocial.size > 0 \|\| needsComm.size > 0)` |
| `reduce_stereotypy` | `criteriaB.has('b1') \|\| needsBehavior.has('vocalDisruption')` — gated to the repetitive-movement/speech criterion or disruptive vocalizations only. The former `needsBehavior.size > 0` catch-all was removed (council 2026-06-02, §4 review Unit 1 D2): it made *any* interfering behavior (aggression, elopement, SIB, noncompliance) add a stereotypy-reduction target. `vocalDisruption`'s function (stereotypy vs. communicative/attention-maintained) is an FBA determination. |
| `reduce_pica` | `needsBehavior.has('pica')` |
| `reduce_smearing` | `needsBehavior.has('smearing')` — function-based hygiene/toileting target. Unlike `reduce_pica`, **not** a Behavior of Danger: the medical contributor (constipation with overflow incontinence / encopresis) is excluded or treated first via the GI referral, and the rationale uses no emergency / no-safe-frequency framing. |
| `boundary_skills` | `needsBehavior.has('boundaryViol')` |
| `transitions` | `criteriaB.has('b2')` (and `'rigidity'` added to needsBehavior). **Remove direction:** if `b2` becomes false, `'rigidity'` is deleted from `needsBehavior` (see [§4.4](#44-side-effects-of-specific-criteria)), and `'transitions'` is taken back only if the sync added it (`ABA_TARGET_SUPPORT`, above). A hand-ticked transitions target stays; the note's rationale for it then drops the "insistence on sameness documented (DSM-5 Criterion B2)" clause, so it never cites an unticked criterion. |
| `self_reg` | `S.behavFreq.emotionalReg === true` |
| `self_help` | Either path adds it once (Set semantics — no duplication): `needsAdaptive.has('toileting' \| 'dressing' \| 'feeding_adl')` **OR** `cogProfile === 'id_severe' \| 'id_moderate'` |

### 9.3 Level-based justification narrative

`autism-ap-builder.html:3091–3100`:

```javascript
const levelData = {
  '1': ['Level 1 — Requiring Support', 'narrative for L1...'],
  '2': ['Level 2 — Requiring Substantial Support', 'narrative for L2...'],
  '3': ['Level 3 — Requiring Very Substantial Support', 'narrative for L3...']
};
const asdLevelKey = (S.asdLevelSC && S.asdLevelRRB)
  ? String(Math.max(...))
  : S.asdLevelSC || S.asdLevelRRB || '';
const [levelLabel, levelText] = levelData[asdLevelKey]
  || ['(level not specified)', 'ABA is medically necessary...'];
```

If no level is set, the letter shows `"(level not specified)"` and falls back to generic ABA-necessity language. The level paragraph drives the bulk of the medical-necessity justification.

### 9.4 Functional-impairment paragraph — domain filtering

`autism-ap-builder.html:3102–3118`:

```javascript
const domainPairs = [
  [S.needsComm.size > 0, 'expressive and/or receptive communication'],
  [S.needsBehavior.size > 0, 'behavioral regulation, emotional regulation, and adaptive coping'],
  [S.safety.size > 0 || needsBehavior.has('elopement') || needsBehavior.has('pica'),
                          'safety awareness and risk management'],
  [S.needsSocial.size > 0, 'social communication, joint attention, peer interaction'],
  [S.needsAdaptive.size > 0, 'adaptive functioning, self-care, and daily living skills'],
  [S.needsSensory.size > 0, 'sensory processing'],
  [hasCoreMotor(), 'motor coordination and planning'],  // toeWalk/gait excluded (§7.10 ABA fence)
  // ... more pairs
];
const domains = domainPairs.filter(d => d[0]).map(d => d[1]);
```

The filtered list becomes a semicolon-joined phrase: *"demonstrates clinically significant functional impairments across expressive and/or receptive communication; behavioral regulation, emotional regulation, and adaptive coping; safety awareness and risk management; ..."*

### 9.5 Safety urgency clause

`autism-ap-builder.html:3120–3125`:

```javascript
const safetyFlags = [
  hasSIB && 'self-injurious behavior (SIB)',
  hasElope && 'elopement/wandering',
  hasAgg && 'aggression toward others',
  hasPica && 'pica (ingestion of non-food items)'
].filter(Boolean);
```

If any safety flag is present, an urgency clause is appended to the impairment paragraph: *"Of particular urgency, [patient] exhibits [flags], establishing medical necessity..."*

Note: this safety-flag list is computed from a different set of state combinations than the `safety.size > 0` check in `ruleABA` (see §7.7, open question 2).

### 9.6 Settings and hours

`autism-ap-builder.html:3159–3161`:

```javascript
const SL = {
  home:'home',
  clinic:'clinic/center-based',
  school:'school/educational setting',
  community:'community settings',
  telehealth:'Telehealth (parent training and supervisory)'
};
const settings = [...S.abaSetting].map(s => SL[s] || s);
const hoursText = S.abaHours === '30plus'
  ? '30 or more hours per week'
  : S.abaHours
    ? S.abaHours + ' hours per week'
    : '{hours per week}';   // brace placeholder: an F2 cursor stop once pasted into Epic
```

### 9.7 Specifier display — intentional omissions

`autism-ap-builder.html:3208–3223` defines `abaSpecMap` mapping specifier keys to letter prose.

**Included specifiers:** `withID`, `withSuspectedID`, `withGDD`, `withSuspectedGDD`, `withBIF`, `withLangImpairment`, `withSuspectedLang`, `withGenetic`, `withNDD`, `withCatatonia`.

**Intentionally omitted:** `withoutID`, `withoutGDD`, `withoutLangImpairment`.

The comment at line 3208 explains: *no-impairment specifiers do not contextualize ABA medical necessity and may weaken authorization*. Stating "without intellectual disability" in a medical-necessity letter invites the reviewer to question whether the level of service is calibrated to the absence of impairment — exactly the opposite of what the letter needs to do.

### 9.8 Reasons-array composition

`_abaContent()` reads `ruleABA().reasons[]` and concatenates the strings (with comma joins) into the medical-necessity sentence. Each rule trigger that fires pushes one human-readable reason. The reasons are not currently validated for grammatical fit — see §7.7 open question 3.

---

## 10. IEP letter content rules

The IEP letter goes to the school system to support eligibility determination and Individualized Education Program development. Unlike the ABA letter (which targets an insurer), the IEP letter targets an educational team — its language is calibrated for educators and emphasizes classroom-relevant functional impact rather than medical-necessity framing. The letter is built by `_iepLetterContent()` (`autism-ap-builder.html:3344`).

### 10.1 Tab gate

See [§5.3](#53-the-iep-hard-gates). Hidden when `schoolDoc === ''` or `ageGroup === 'toddler'`.

### 10.2 Diagnosis code and label

`autism-ap-builder.html:3349–3356`:

```javascript
const dxCode = S.diagStatus === 'confirmed' ? 'F84.0' : 'Z03.89';
const reLineLabel = S.diagStatus === 'confirmed'
  ? 'Autism Spectrum Disorder (ICD-10: F84.0)' + (levelLabel ? ' — ' + levelLabel : '')
  : S.diagStatus === 'suspected'
  ? 'Autism Spectrum Disorder — under evaluation (ICD-10: Z03.89)'
  : 'Neurodevelopmental evaluation completed; autism spectrum disorder not diagnosed (ICD-10: Z03.89)';
```

| `S.diagStatus` | Code | Label |
|---|---|---|
| `'confirmed'` | F84.0 | "Autism Spectrum Disorder (ICD-10: F84.0) — Level X (...)" |
| `'suspected'` | Z03.89 | "Autism Spectrum Disorder — under evaluation (ICD-10: Z03.89)" |
| `'ruleOut'` | Z03.89 | "Neurodevelopmental evaluation completed; autism spectrum disorder not diagnosed (ICD-10: Z03.89)" |

On rule-out letters the preview HTML also drops the `Diagnosis:` prefix from the `Re:` line — the label there records that no diagnosis was assigned, and "Diagnosis: ... not diagnosed" reads as a contradiction.

### 10.3 ASD-ruled-out framing

Everything in this subsection is gated on one local flag at the top of `_iepLetterContent()`:

```javascript
const ruledOut = S.diagStatus === 'ruleOut';
```

The problem it solves: before this gate existed, a rule-out letter asserted autism in
several places (the "Core ASD-Related Accommodations" heading, the ASD-specific social
skills and visual-supports service blocks, the ESY regression argument, the feeding
accommodation) while its own diagnosis paragraph said a diagnosis was still pending. The
A&P note (`autism-ap-builder.html`, the `ruleOut` branch of the clinical summary) says the
opposite — that full DSM-5 criteria are not met — so the letter contradicted both itself
and the chart. Council review 2026-08-21 (clinical psychology / ESE / SLP / OT / PT): a
district team reading "diagnosis pending" defers and waits for a diagnosis that will never
arrive. State the negative plainly and once, then pivot to the functional findings.

**Lead with what was found, not with what was excluded.** The letter once carried six
separate mentions of autism's absence, three of them in the `Re:` line and the first two
paragraphs, and three of those six were the same reassurance reworded: "ruling out autism does not
settle eligibility", "the absence of an autism diagnosis does not bear on them", "autism has been
ruled out; the need for evaluation has not". Said once that is a pivot; said three times it argues
with a reader who was not arguing.

The maintainer's account of the actual reader settled it on 2026-08-22: **the school usually has no
idea an autism evaluation happened**, so the negative was answering a question nobody asked. There
is now exactly one mention, placed after the diagnoses that are present — "Autism spectrum disorder
was considered and criteria were not met." The `Re:` line reads "Developmental and behavioral
evaluation completed (ICD-10: Z03.89)" and no longer leads on a negative; Z03.89 already encodes
observation with the condition ruled out, for a reader who reads codes.

The `schoolDoc === 'iep'` branch keeps a second mention in `ruleOutIEPCategoryReview`, and that one
is load-bearing: if the student holds eligibility under the Autism category and the letter is silent,
the team has no way to know the category needs revisiting. Do not collapse it into the single mention.

**Diagnosis paragraph.** Built from two pieces so all three letter surfaces render the same
prose: `ruleOutReferralTail` (the subject-dependent opening — the plain-text surface prefixes
a pronoun through `v3()`, HTML and Word prefix the `{Student Name}` placeholder) and
`ruleOutDxRest` (subject-free sentences). The rest carries, in order: criteria formally
considered and not met **at this evaluation** (time-anchored so the chart does not foreclose
re-evaluation); the co-occurring diagnoses `coDxs` — which the pre-gate code silently dropped
on rule-out letters, losing the letter's strongest documented anchor; and the pivot to IDEA,
which conditions eligibility on an educationally-defined category plus a resulting need for
special education, not on any particular medical diagnosis (34 C.F.R. §§300.8(a)(1),
300.304(c)(6), 300.306(c)(1)(i)).

**Related-services note** (`ruleOutRelatedSvcNote`). Fires when communication, sensory, or
motor findings are present; the domain list in the sentence is built from which of those
actually fired, so the letter never claims a motor finding it does not have. It exists
because SLP/OT/PT needs are routinely dismissed once autism is off the table on the grounds
that none of them names an eligibility category. They do not have to: therapy is a related
service under any category (34 C.F.R. §300.34).

**Candidate eligibility categories** (`eligibilityCandidates`). Rule-out letters only; renders
as its own "Eligibility Categories for the Team to Consider" section after the request section
in all three surfaces. Replaces a bracketed clinician instruction that pushed the work back
onto the clinician.

| Candidate | Derived from | Cite |
|---|---|---|
| Language Impaired | `comorbid.has('language_disorder')`, any `needsComm` expressive/receptive/AAC, or `langLevel` in nonverbal/singleWord/phrase | §300.8(c)(11); Fla. Rule 6A-6.030121 |
| Speech Impaired | `needsComm.has('oral_motor')`, `hasSpeechSoundErrors()`, `hasReducedIntell()` | §300.8(c)(11); Fla. Rule 6A-6.03012 |
| Other Health Impaired | `hasConfirmedADHD()`, `adhd_suspected`, `epilepsy`, `sleep_disorder` | §300.8(c)(9); Fla. Rule 6A-6.030152 |
| Specific Learning Disability | confirmed `ld_reading`/`ld_math`/`ld_written`; else `ld_suspected` renders the suspected variant | §300.8(c)(10); Fla. Rule 6A-6.03018 |
| Intellectual Disability | `hasID()` or `specifiers.has('withID')` | §300.8(c)(6); Fla. Rule 6A-6.03011 |
| Emotional/Behavioral Disability | (`anxiety` or `depression`) **and** (`S.emotionalReg` or any `needsBehavior`) | Fla. Rule 6A-6.03016 |
| Developmental Delay | `ageGroup === 'preschool'`, `withGDD`, or `withSuspectedGDD` | §300.8(b); Fla. Rule 6A-6.03027 |

Speech Impaired and Language Impaired are listed separately because **Florida** splits the single
federal "speech or language impairment" category (§300.8(c)(11)) into two eligibilities with
different criteria and different evaluators; a student can qualify for one and not the other.

The Developmental Delay candidate states Florida's ceiling — ages three through nine **or through
completion of grade 2, whichever occurs first** — quoted from the adopted 9/20/2022 text of Rule
6A-6.03027 (the amendment that widened the rule from three-through-five and renamed it). The `ageGroup` buckets cannot
see grade level, so the limit is stated in the letter for the team to apply rather than gated in
code. Note also that under §300.111(b) it is the *State* that adopts the term and its age range;
an LEA may not adopt it independently. Florida has adopted it.

**Emotional/Behavioral Disability is derived, as of 2026-08-21.** It was originally omitted on the
reasoning that districts weight physician language heavily and an EBD determination carries
placement and disciplinary consequences. The maintainer overrode that: the category is valid and
should be available. It is derived conservatively — an anxiety or depression diagnosis alone does
not fire it, because the category turns on duration and degree this tool does not capture. It
fires only when an internalizing diagnosis coexists with documented dysregulation or interfering
behaviour, and the entry says plainly that duration and degree are the team's determination
rather than a conclusion of the evaluation. Autism is still never listed — the letter just ruled
it out.

**Fallback.** When nothing derives, `eligibilityFallback` renders a clinician bracket instead, so
the letter is never silent on category.

**Request-section variants.** Three centralized strings, printed identically by all three surfaces:

| String | Fires when | Replaces |
|---|---|---|
| `ruleOutEvalRequest` | `schoolDoc` is `iep_needed` or `neither` | The "diagnosis pending" paragraph; anchors on child find, including §300.111(c)(1)'s express reach to children "advancing from grade to grade" — the usual ground a district uses to decline a passing student — plus §300.301(b) on who may request an evaluation |
| `ruleOutAsk504` | `schoolDoc === '504'` | The Autism-category eligibility ask |
| `ruleOutIEPCategoryReview` | `schoolDoc === 'iep'` | Nothing — new. Tells the team to re-categorize an existing Autism-category IEP rather than treat the changed diagnosis as grounds to drop eligibility |

The 60-school-day timeline paragraph and the FBA and psychoeducational paragraphs now print on
rule-out letters too. They are procedural asks, not diagnosis-dependent claims, and the pre-gate
code withheld them from rule-out letters for no defensible reason.

**Service-block variants.** `social_skills_school` drops "autism-specific"; `esy` re-anchors the
regression argument to documented level of need rather than to ASD; `visual` describes visual
supports as research-supported for students with communication, attention, and self-regulation
needs rather than as ASD-specific; the `language_disorder` SLP goal drops its "distinct from
ASD" contrast; and the generic feeding accommodation drops "in ASD" from its explanation of
sensory-based selectivity. Each is a one-line ternary at the point of use — the ask survives
unchanged, only the claim about autism is removed.

### 10.4 The opening request paragraph

Council review 2026-08-21 found the letter buried its ask: a reader met the title, a dense
diagnosis paragraph and the whole educational-impact section before reaching the request at line
35 of 105. `requestPara` now states the request as an ordinary second opening paragraph, in all
three surfaces, immediately after the salutation.

**It was first built as a bulleted block headed "What I Am Asking the Team to Consider", and the
maintainer rejected that on sight.** The reasons are worth keeping, because they generalise to any
future addition to this letter: every other heading here is a noun phrase, so a first-person
sentence heading broke the register; the lead line narrated the document to its own reader, which
a consultant letter does not do; and the bullets were imperatives — *Complete… Consider… Note the…*
— which is a physician issuing instructions to a school team, the precise opposite of the
collaborative tone the rest of this work was aiming at. Prose, no heading, no bullets.

The closing clause is assembled as `reqTailStr` rather than a comma-joined list, so the sentence
stays grammatical whichever combination fires: a bare full stop, "together with X", or "together
with X and Y". The first attempt produced a run-on with no conjunction, and made the
IEP-already-in-place branch say "described below" twice in consecutive sentences.

Contact routing lives in the closing paragraph only, and routes to the **practice**, never to the
individual physician, and never promises attendance. The maintainer's instruction was that the team
reach out to the office and the physician decides case by case from there. The council's ESE
director had reached the same place from the other direction: an offer of presence the clinic
cannot honour costs more credibility across repeated letters than it gains on any one.

### 10.5 Repetition control: which surface owns an ask

A ruled-out letter was once asking for the same thing many times over: the FBA eight times, the
psychoeducational evaluation seven, visual supports five, and both the evaluation request and the
60-day timeline twice each. Repetition does not read as thoroughness to a district team; it trains
them to skim, which costs the asks that appear only once.

Two rules now decide who owns an ask, and the distinction between them is the important part:

**Accommodation versus accommodation — the fuller one wins.** `needsBehavior.has('rigidity')`
suppresses the short `schedItem` core accommodation, because the detailed "Transition supports"
bullet in `accomBeh` says everything it says and more. Safe because both land on the *same*
accommodations page of the IEP, so nothing is lost in transcription. This applies to every letter,
not only ruled-out ones.

**Service versus accommodation — both render, deliberately.** A suppression keyed on
`schoolSvc.has('visual')` / `has('sensory')` was built and then **reverted on 2026-08-21 at the
maintainer's direction.** Services and accommodations land on *different pages* of an IEP and are
decided in different parts of the meeting; the general-education teacher who implements day to day
may only ever read the accommodations page. An ask that exists solely inside a services paragraph
can be lost in transcription, and that failure is more expensive than the repetition. Do not
re-introduce that suppression.

Genuine duplicates were removed instead: the request section no longer restates the ask or the
timeline (the opening paragraph carries both), and its FBA and psychoeducational paragraphs are
gone because they fired on conditions identical to their Recommended Services blocks. The
suspected-SLD educational-impact bullet states impact only; its recommendation lives in Services.

### 10.6 Assessment Results (free-text instrument summaries)

`S.iepInstruments` is a single free-text field in **§2 Diagnostic Workup, Testing & Next Steps**, rendered verbatim as an
"Assessment Results" section **between the diagnosis paragraph and Educational Impact** — evidence,
then interpretation. IEP letter only: it does not touch the A&P note or the ABA letter.

**Free text was chosen deliberately over structured entry.** Instruments vary enormously (WISC-V
indices, Vineland domains, BASC scales, CTOPP, WIAT), a form covering them would be large to build
and worse to fill in at the end of a clinic day, and the resulting data-entry burden was the
maintainer's stated concern. One box, clinician-structured. Do not "improve" this into a structured
capture without asking.

**Blank line starts a new paragraph.** `instrumentBlocks` splits the field on blank lines,
trims each block and drops empty ones. The HTML and Word surfaces emit one `<p>` per block, with
single newlines rendered as `<br>` inside it; the plain surface rejoins blocks with a blank
line. All three therefore agree on what a block is, and messy input -- leading blank lines, four
consecutive newlines, trailing whitespace-only lines -- normalises to the same clean output.

**The first line of a multi-line block is bolded** in the HTML and Word surfaces: it is the
instrument name, and it gives a district reader an anchor to scan by when several instruments run
in sequence. A block containing only ONE line gets no bold -- there is no name line separate from
its content, so emphasising it would set the whole entry, scores and all, in bold. That is why
`head` may be empty. Plain text has no bold and simply rejoins head and body, reconstructing what
the clinician typed exactly; formatting is free to differ across the three surfaces, presence is not.

This replaced a single `<p>` full of `<br>` on 2026-08-23. That was the right primitive for the
terse one-line entries the field was designed around, and the wrong one for what the maintainer
actually writes: instrument name, an explanation of what it measures, then the results, several
instruments deep. Rendered as one paragraph that was an undifferentiated wall -- and the Word
letter a district receives came out worse than the plain text pasted into Epic, which is backwards.

Interior line breaks are preserved — the clinician's own layout is the point of a free-text field —
so the HTML and Word surfaces convert `
` to `<br>` after escaping, and the plain surface inserts
the text as-is. The value is trimmed so a trailing newline from a paste does not render an empty
paragraph.

The field carries the standard PHI hint plus a **year-only** reminder for test dates, since an exact
administration date is the obvious thing to paste in and is PHI under this project's rules.

**It was first placed in §7 School & Educational Supports and moved on 2026-08-21**, because the
maintainer could not find it. It had been filed by where its text comes *out* — it feeds the IEP
letter, so it went with the school inputs — rather than by what the clinician is *doing*, which is
recording test results. At ~8,500px down a 10,600px form it sat five sections away from the
prior-testing block, the form's only other testing content. It is now at ~2,300px, directly above
that block. The general rule, worth keeping: **place an input where the task lives, not where its
output goes.** It sits deliberately outside the collapsed prior-testing disclosure — an open
textarea is the one control that advertises itself without being clicked, which is what this field
needed and did not have.

It is independent of `priorTestingCite`: that sentence names ASD screeners the clinician marked
"consistent" and is suppressed on ruled-out letters, whereas this is whatever the clinician chose to
report. Both may appear on the same letter without conflict.

The IEP signature block no longer emits `{Phone Number}` — the clinician pastes a signature line
that already carries it (maintainer, 2026-08-21). The ABA letter never had one.

### 10.7 Citation register: pediatrician, not lawyer

A ruled-out letter carried 17 legal citations; a confirmed-autism letter carried 2. The maintainer's
direction was to cite "as a pediatrician would and not a lawyer, in a way that increases likelihood
of collaboration." The letter now carries 10.

Kept: the eligibility pivot (one citation, not three), child find reaching a student advancing from
grade to grade, related services under any category, and the Florida evaluation timeline. Each
establishes something a team may not already know. Dropped: parallel federal citations for duties
already cited under a Florida rule, procedural citations aimed at the school rather than the family,
and the federal category definitions inside eligibility entries — those entries now carry their
Florida rule alone, which is the one a Florida district operates under.

The survivors were also reframed. "The district must" became "it may help to note." The sections
remain verified in [references.md §9](references.md#9-education-law--idea-and-florida-ese-rules)
even where the letter no longer surfaces them: dropping a citation from the prose is not retiring it.

### 10.8 Citation audit (2026-08-21)

Every regulatory citation in the IEP letter was read against the official source on 2026-08-21 —
federal sections on eCFR, Florida rules on flrules.org cross-checked against Cornell LII. Full
record in [references.md §9](references.md#9-education-law--idea-and-florida-ese-rules). Four
errors were found; three of them predated the ruled-out work and were reaching confirmed and
suspected letters as well:

| Was | Now | Why it mattered |
|---|---|---|
| `Fla. Rule 6A-6.0331(3)(d)`, "60 **school** days" | `6A-6.0331(3)(g)`, "60 **calendar** days" | (3)(d) is the general-education-intervention requirement, not a timeline. The 60-school-day rule is (3)(f) and applies only to consent signed on or before 6/30/2015. Sixty school days is ~3 calendar months against the real ~2 — the letter was handing districts a month they do not have. |
| `34 C.F.R. §§300.301–302` | `§300.301(c)(1)` | §300.302 is "Screening for instructional purposes is not evaluation" and says nothing about timelines. |
| `§300.324(b)(1)` for "a parent may request an IEP team meeting at any time" | `§300.324(b)(1)(ii)(C)`, sentence rewritten | The section does not say that. It obligates the team to revise the IEP to address information provided by the parents — accurate, and a stronger hook for an enclosed evaluation. |
| OHI candidate: "limited alertness to educational stimuli" | Tracks §300.8(c)(9) | The original inverted the definition, which is limited strength/vitality/alertness *with respect to the educational environment*. |

The Autism-category ask now also carries Florida Rule 6A-6.03023 alongside §300.8(c)(1).

**Florida Rule 6A-6.03028 was added 2026-08-21**, after the maintainer asked whether it applied. It does, and
it had been missing: it is the Florida rule governing FAPE and IEP development, which is the letter's whole
subject. Two provisions are cited — `(1)` entitlement to FAPE (which expressly reaches a student who is advancing from
grade to grade), and `(3)(j)2.c.` the Team's duty to revise the IEP to address information provided by the
parents. Both were chosen because they turn something the letter asks for into something the district owes.

A third, `(3)(g)1.` (the Team must consider student strengths), was briefly added to the strengths sentence and
**reverted the same day at the maintainer's direction**. The strengths sentence is the one warm, child-centred
line in a letter that already carries 17 legal citations, and turning it into a compliance obligation cost more
in tone than the leverage was worth. Do not re-add it.

**Adopted text only.** Every Florida rule cited was read from the document linked under its
flrules.org "Latest version of the final adopted rule presented in Florida Administrative Code"
header, never from a Notice of Proposed Rule, and each carries a recorded effective date
(references.md §9). Federal sections were read on eCFR, whose Recent Changes view shows no
amendment to 34 C.F.R. Part 300 since 8/10/2017.

A multi-rule **Notice of Rule Development** published 3/16/2026 touches 6A-6.030121,
6A-6.03018, and 6A-6.0331. It is development-stage — not proposed, not adopted, not effective —
and nothing from it is cited here. Florida rulemaking runs Development, then Proposed, then
Final; only a Final notice changes what this tool should say.

One wording consequence of reading the text closely: §300.111(a)(1) is framed as a **State**
obligation, not a district one. `ruleOutEvalRequest` therefore states child find in the passive
voice and attributes the district-level duty to the introductory text of Rule 6A-6.0331, which
is where Florida actually puts it. Note that duty sits in the rule's unnumbered preamble, so it
is cited without a subsection number.

**The suspected-diagnosis wording is a deliberate keep.** On a suspected letter the diagnosis
sentence reads "has received a diagnosis of Autism Spectrum Disorder (ASD), suspected". This was
raised with the maintainer on 2026-08-21 as arguably overstating certainty to a school reader, and
the maintainer's decision was to keep it unchanged. A comment at the `dxStr` site says the same.
Do not rewrite it to "is under evaluation for" in a cleanup pass; it reads as a defect and is not one.

**Case law is deliberately absent.** CourtListener was searched during the audit. A physician
recommendation letter argues from the regulations; citing litigation in it would misrepresent
what the document is and invite the district to read it as a threat.

### 10.9 Trauma opt-in gate

`autism-ap-builder.html:3384, 3636`:

```javascript
if (S.comorbid.has('trauma') && S.traumaIncludeInIEP) {
  comorbidPhrases.push('...');
}
```

Default behavior: trauma is **omitted** from the IEP letter even when present in `S.comorbid`. The clinician must check `traumaIncludeInIEP` to include it. When included, the IEP letter preview displays a banner at the top warning that trauma content is present in the educational record (`autism-ap-builder.html:3636–3638`). See [§6.4](#64-the-trauma-iep-gate) for the rationale.

### 10.10 Educational impact bullets

`autism-ap-builder.html:5814–5985` builds the `impacts` array, which becomes the "Educational Impact" section on all three letter surfaces. There are two kinds of line, and they are kept apart on purpose.

**Lead-in (`impactLead`).** On an autism letter: "These conditions are associated with the following challenges that require specialized support in the educational setting:". It read "result in" until the 2026-12-28 council; "result in" asserts a cause over lines that now say "can". The rule-out lead-in reads "The findings below bear on educational performance and on the support needed in the school setting:" (changed 2026-12-29, see the follow-up below).

#### Lines for needs the clinician ticked (seen at the evaluation)

| Domain bullet | Trigger | Letter text emphasis |
|---|---|---|
| Communication | `needsComm.size > 0` | Verbal/nonverbal communication affecting classroom participation |
| Social | `needsSocial.size > 0` | Social comprehension, perspective-taking |
| Behavior | `needsBehavior.size > 0` | Concatenates sub-bullets per behavior type (aggression → safety; elopement → risk; tantrums → regulation; rigidity → inflexibility; vocal disruption → classroom disruption; pica → supervision) |
| Sensory | `needsSensory.size > 0` | Sensory processing affecting attention/regulation |
| Motor | any motor group below is true (guarded on the groups, not `needsMotor.size`, so no key can print an empty list) | Composed from the checked needs (hand skills: fine/handwriting/coordination/DCD; gross or low tone; low tone; coordination/DCD; gait when `gaitFindings().ptIndicated`), joined with `andList()`; preschool and 6+ wording differ |
| Adaptive | a checked school self-care box (toileting, dressing, feeding_adl, hygiene) | Self-care, daily living. Community safety, community independence, and menstrual care do not trigger it |
| Safety awareness | `needsAdaptive.has('commSafety')` | Family-attributed: limited hazard awareness in community settings affecting arrival/dismissal and field trips. A separate physician sentence follows: direct instruction in safety routines may be appropriate as an IEP goal, team decides who provides it; examples are age-banded (`isTeenPlus()` gets parking lots/streets and whom to contact if separated). It lives here, not in the accommodation, because an accommodation carries no measurable goal and this line also prints when an elopement aide replaces the supervision accommodation |
| Community living skills | `needsAdaptive.has('commIndependence') && isTeenPlus()` | Family-attributed need for support with routines outside the home (way-finding, errands, transportation), pointed to community-based instruction and the transition plan. Teens and young adults only; no standalone transition paragraph (maintainer decision 2026-09-26) |

#### Lines for co-occurring diagnoses (expected from the diagnosis)

The diagnosis paragraph says of the co-occurring diagnoses: "each of which can affect school functioning as described below" (`autism-ap-builder.html` on the three surfaces; it read "each of which contributes to the educational challenges described below" until 2026-12-28). **Every key in `coLabels` must therefore print an impact line.** `tests/unit.mjs` holds this: it ticks each co-occurring diagnosis alone, on every age band and on both autism and rule-out letters, and fails if a named diagnosis has no line. Before 2026-12-28 only DCD (through Motor) and the learning disabilities had one, so ADHD, anxiety and the rest were named with nothing beneath them.

The tool records no classroom observation for any of these diagnoses, so each line is limited to three kinds of statement:

1. a general statement about the condition, in "can" ("ADHD can affect ...");
2. a status the click itself records (suspected, features present at this visit, a ticked PFD domain);
3. a request (teacher observations, tell the family the same day).

Never "affects", never "the family reports" (no control records a family report for these), and nothing about treatment, medication taken, or symptom content, because no control records them. The one indicative, "a language disorder affects vocabulary, grammar, and sentence structure themselves", states what the diagnosis is (the checkbox reads "distinct from ASD"), not what happens at school.

**Placement.** Language sits directly after Communication, because its short form says "described above". All other diagnosis lines are grouped after the ticked-need lines and before the learning-disability lines, so what was seen at the evaluation stays apart from what a diagnosis predicts. Active catatonia leads the group because it is the one line with a same-day instruction. (The council split 3 to 3 between this and placing ADHD, anxiety, mood, OCD and eating beside the related need lines; the ESE director, who owns placement, chose grouped.)

| Line heading | Trigger | Variants |
|---|---|---|
| Language | `comorbid.has('language_disorder')` | Full form when no communication need is ticked; short "In addition to the communication difficulties described above" form when the Communication line prints, covering only language structure and its academic consequences; a third short form with no "written expression" when `langLevel` is nonverbal, single words or phrases. Preschool wording for the first two. On a rule-out letter the autism contrast ("separate from the social communication differences of autism", "not explained by autism alone") is dropped |
| Catatonia | `comorbid.has('catatonia')` | "The student currently has features of catatonia" (what the checkbox records; treatment is not recorded). Not willful, do not press, the team may need to adjust attendance and day length, same-day notice to the family. The only line allowed more than three sentences |
| ADHD | `hasADHD()` | Confirmed: heading and content follow the presentation (combined, or inattentive and hyperactive both ticked: both halves; inattentive: attention half; hyperactive-impulsive: activity half, with its own closing sentence). Adolescent and young adult add time management. Preschool has its own wording. **Suspected only** (`!hasConfirmedADHD()`): "ADHD is suspected and has not been confirmed", no presentation split, and a request for teacher observations. It does not say an evaluation is under way: the checkbox reads "confounding variables / insufficient data" |
| Anxiety | `comorbid.has('anxiety')` | Preschool examples differ (separation, group activities) |
| Mood and energy | `comorbid.has('depression')` | One wording. Nothing from `depressionSafety` may reach the letter (unit-tested) |
| Obsessive-compulsive symptoms | `comorbid.has('ocd')` | Describes what staff will see (time, slow starts, rechecking, avoidance), not the student's thoughts: the checkbox covers "obsessive-compulsive features". When the rigidity need is also set, one clause separates it from the sameness described under Behavior |
| Stress response | `comorbid.has('trauma') && traumaIncludeInIEP` | Same opt-in as the diagnosis label ([§10.9](#109-trauma-opt-in-gate)); the word "trauma" is not used; ends "the details of that history are not needed to provide this support" |
| Eating and mealtimes | `arfid`, `pfd_chronic`, `pfd_acute`, or `pfd_suspected` | **One line for all feeding diagnoses.** ARFID; confirmed PFD; both together (one merged sentence); or suspected PFD alone, which asserts no impact ("has not been confirmed") and asks for mealtime observations. Acute PFD (without chronic) adds "recent ... and may change". Adolescent and young adult ARFID adds "not related to concerns about weight or body shape". Preschool wording for meals and energy. A safety sentence prints only when the matching `pfdDomains` box is ticked on a confirmed PFD: `skill` gives the texture / positioning / supervision sentence, `medical` without `skill` asks the school nurse to confirm precautions. ARFID mechanism and weight or nutrition detail stay out |
| Sleep and daytime alertness | `comorbid.has('sleep_disorder')` | Adolescent and young adult add "particularly during morning classes" |
| Seizure disorder | `comorbid.has('epilepsy')` | One wording. "Anti-seizure medication, where prescribed" asserts nothing about this student; the last sentence hands seizure type and control to the student's clinicians, because the tool records neither |
| (none) | `comorbid.has('catatonia_history')` | No line and no name. A past episode of catatonia was a "Health monitoring" watch-and-report line from 2026-12-28 until the maintainer took it out of the school letter on 2026-12-29: with no current limitation at school it belongs in the medical record only |
| SLD (confirmed) | `comorbid.has('ld_reading' \| 'ld_math' \| 'ld_written')` | Domain-specific SLD impact |
| SLD (suspected) | `comorbid.has('ld_suspected')` + no confirmed domains | Recommend psychoed eval to characterize domain |

**Decided by council, 2026-12-28** (independent voices, three rounds: ESE director, DBP attending, child and adolescent psychiatrist, speech-language and feeding panel, sleep medicine and neurology panel, autistic parent reviewer). Final scores for this design were 82 to 86 of 100, below the 95 threshold, with no veto outstanding. Each specialty wrote its own lines. The same council made five adjacent changes so the letter does not contradict itself:

- **Rule-out letter** (amends the 2026-08-21 council's text, unanimous): "which affects educational performance" became "which can affect educational performance", and "The functional impairments described below were directly observed at this evaluation" became "The functional findings described below were documented at this evaluation", because the diagnosis lines (and the existing family-reported safety line) were not observed.
- **Catatonia labels** no longer carry "F06.1": the impact line explains the condition, and a bare psychiatric code tells a teacher nothing.
- **Suspected PFD** gets its own "Feeding (evaluation pending)" accommodation in place of the confirmed one (oral-motor processing, dysphagia precautions), which contradicted "has not been confirmed".
- **OCD accommodation** no longer names "symmetry or contamination concerns" or "reassurance-seeking", which the tool does not record.
- **On-screen reminder** (preview only, never copied) when depression, OCD or active catatonia is ticked (a past episode no longer reaches the letter, 2026-12-29), asking the clinician to confirm the family, and the student where appropriate, want it shared. It is a reminder, not a gate: the only way to leave one of these out of the letter is to untick the diagnosis.

**Code-review follow-up, 2026-12-29** (maintainer asked for every review finding to be fixed; this wording was not put to the council, so it is open to the maintainer's edit):

- **Rule-out lead-in** now reads "The findings below bear on educational performance and on the support needed in the school setting:". The earlier "affect educational performance and require specialized support" was false when the only line below it was a suspected or history-only diagnosis.
- **Confirmed wins in the name list.** `adhd_suspected` is not named when a confirmed ADHD presentation is ticked, and `pfd_suspected` is not named when chronic or acute PFD is ticked, so the letter never calls one diagnosis both established and pending. The `pfd_suspected` label lost its em dash.
- **Suspected-only ADHD** gets its own "Attention (ADHD suspected, not confirmed)" accommodation (seating, chunked work, movement breaks as needed) with no extended-time request. This is the IEP letter only; the note's own accommodation list is a different reader and is unchanged.
- **Confirmed PFD accommodation** carries the oral-motor, adaptive-utensil and dysphagia wording only when the feeding-skill domain is ticked; otherwise the school nurse confirms with the family whether any mealtime precautions apply.
- **OCD accommodation** no longer says "ritual-related processing demands".
- **Tests** (`tests/unit.mjs`): every pair of diagnoses is checked, the accommodation gates above are pinned, and the on-screen reminder is held to the preview builder.

**Left open for the maintainer** (the council's unresolved questions): whether a clinician should be able to leave a diagnosis line out (controlled seizures, a mild sleep problem); that active catatonia is named twice in the diagnosis paragraph (specifier and label); that active catatonia has no accommodation line; that the `adhd_suspected` label still says "under evaluation"; and that the `ocd` checkbox ("OCD / obsessive-compulsive features") prints as the full disorder. **Settled by the maintainer on 2026-12-29:** no new opt-ins for depression, OCD or active catatonia (trauma's stays); a past episode of catatonia leaves the school letter; depression gets an accommodation line (§10.12).

### 10.11 Service rationale blocks

`autism-ap-builder.html:3437–3544` builds the `svContent` object, with one block per service the IEP letter recommends. Each block fires when its membership condition holds in `schoolSvc`.

| Service | `schoolSvc` key | Content |
|---|---|---|
| Speech-Language Pathology | `slp_school` | Goals concatenated from needsComm, langLevel, pragmatics, articulation, language_disorder. Preschool wording differs (§2.1) |
| Occupational Therapy | `ot_school` | Sensory plan + fine motor + motor planning (coordination box or DCD) + adaptive self-care. Auto-added by `syncSchoolSvcFromNeeds()` on sensory, fine/handwriting/coordination, DCD, or a school self-care box (`SCHOOL_SELF_CARE`: toileting, hygiene, dressing, feeding_adl). Community safety and community independence alone do not add it: school OT has no goal to write for them (follow-up council 2026-09-26). The note's outpatient `ruleOT` likewise ignores community safety alone (see §7), but still fires on community independence or menstrual care alone. Preschool wording differs (§2.1) |
| Physical Therapy | `pt_school` | Gross motor / hypotonia / low tone, toe walking (heel-toe pattern, ankle flexibility), gait (balance, fall prevention) + safe navigation. Auto-added by `syncSchoolSvcFromNeeds()` on gross, hypotonia, DCD, or `gaitFindings().ptIndicated` (not on toe walking alone) |
| Counseling | `counseling` | Anxiety/depression/OCD/coping/boundary goals. The social generalization goal prints only with a social basis (`socialBasis`: autism not ruled out, which includes no status chosen yet; a ticked `social_skills_school` service; any criterion A1 to A3, a social need, the boundary concern, or a pragmatic language deficit), and names "specialized social skills instruction" only when `social_skills_school` is also requested (maintainer 2026-12-31). No "Goals:" clause when none applies; counseling suggested for ADHD, trauma or emotional regulation alone on a ruled-out letter prints with no goal, which the maintainer accepted |
| Social Skills | `social_skills_school` | **Always prints when ticked, and counts as a social basis for the counseling goal** (maintainer 2026-12-31: a tick made by hand is a manual override; the sync suggests this service only on a social need or the boundary concern, so a tick with neither is the clinician's judgment). A gate on this block was tried and withdrawn the same day. Formal or pedantic speech is not a basis (only the pragmatic chip is). Structured ASD-specific group; age-calibrated content (vocational context for adolescent/young adult). Drops "autism-specific" when `ruledOut` |
| 1:1 Paraprofessional | `aide` | Elopement risk + behavior safety + communication access + school self-care (one or more `selfCareItems`, named in the age-banded wording: "hands-on adult support during the school day with ..."). Community boxes never feed the aide rationale |
| Extended School Year | `esy` | Regression risk over long breaks. When `ruledOut`, the argument re-anchors to documented level of need rather than to ASD |
| Low Student-to-Teacher Ratio | `lowRatio` | Sensory regulation + individualized pacing + behavioral consistency |
| Sensory accommodations | `sensory` | Developed with OT; noise-canceling, sensory breaks, calm space |
| Visual supports | `visual` | Schedules, task sequences, transition warnings. When `ruledOut`, described as research-supported for students with communication, attention, and self-regulation needs rather than as ASD-specific |
| Functional Behavior Assessment | `fba` | Conducted by BCBA; lists behavioral concerns by type |
| Psychoeducational evaluation | `psychoed` | IQ + academic achievement + SLD eligibility determination. **When `withGDD` or `withSuspectedGDD` is set**, renders instead as "Developmental Evaluation": a standardized developmental instrument across the five developmental areas, feeding the Developmental Delay determination (see §10.13) |
| Specialized academic instruction | `sped` | Calibrated to present level; **if `hasID() && specifiers.has('withID')`**: append "consider modified curriculum, FAA (Florida Alternate Assessment), transition planning" |

The recommendations are coordinated — checking `aide` for a child with `safety.has('elopement_counsel')` produces a paragraph that explicitly cites the elopement risk as the rationale.

### 10.12 Accommodations

Four accommodation groups, each populated conditionally:

**`accomCore`** — two items: a predictable daily schedule with advance transition notice, and visual supports calibrated to developmental level. **Their gating depends on diagnostic conclusion.**

On confirmed and suspected-ASD letters they fire unconditionally, under the heading "Core ASD-Related Accommodations": the evidence for them spans the spectrum, so the diagnosis alone justifies the ask.

On rule-out letters the diagnosis is gone, so they behave like every other accommodation in the letter — heading becomes "Structure and Predictability Accommodations", and each item fires only on a supporting finding:

| Item | Fires on (rule-out only) |
|---|---|
| Predictable schedule / advance transition notice | `needsSensory.size`, `S.emotionalReg`, `comorbid.has('anxiety')`, `hasConfirmedADHD()`, `adhd_suspected`, `hasID()` |
| Visual supports | `needsComm.size`, `comorbid.has('language_disorder')`, `langLevel` in nonverbal/singleWord/phrase, `hasID()` |

`needsBehavior.has('rigidity')` is deliberately **not** a trigger for the schedule item. Rigidity already produces the far more detailed "Transition supports" bullet in `accomBeh` (advance warning, visual schedule at desk and board, first-then board, extended transition time), and firing both puts the same ask in the letter twice. One version of each ask, never two.

The heading and lead sentence are carried on the content object as `accomCoreHeading` and
`accomCoreLead` so all three letter surfaces stay in sync. That parity is now enforced by the
invariants lane (`IEP_SHARED_FIELDS`) rather than by convention: `accomCoreLead` originally reached
only the on-screen preview, so the rule-out rationale never appeared in the plain text the clinician
pastes into Epic, and no lane could see it because the golden lane snapshots only that plain
surface.

**`accomIndividual`** — Triggered by specific need or comorbidity findings. Sensory accommodations, motor accommodations, language-specific accommodations.

- **Motor accommodations** are composed from the checked motor needs (follow-up council 2026-09-22), one part each, joined with semicolons: hand skills (fine, handwriting, coordination, or DCD), gross/low tone (adapted PE *evaluation* at 6+, PT or adapted PE *consultation* at preschool), low-tone seating, and coordination/DCD step-by-step modeling. When `comorbid.has('ld_written')`, the 6+ hand-skills part drops keyboarding because the written-expression SLD accommodation already carries it. The A&P note's IEP/504 list composes the same parts in the note's shorter voice, with the same de-duplication.
- **Safety supervision** fires on `needsAdaptive.has('commSafety')`, except when a 1:1 aide is requested for elopement (continuous supervision already covered). It ends "reduced as the student shows safe routines in these settings" so supervision reads as fading, not permanent; the teaching itself is in the Safety awareness impact line.

**`accomIDMod`** (`autism-ap-builder.html:3569–3573`) — Gated by **both** `hasID() === true` *and* `specifiers.has('withID')`:
- Modified curriculum
- Florida Alternate Assessment (FAA)
- Specialized instruction calibrated to cognitive profile

The double gate is important: suspected ID alone (`withSuspectedID`) does not produce modified-curriculum recommendations because IDEA requires formal eligibility determination first. Including these accommodations prematurely could prejudice the school evaluation.

**`accomBeh`** (`autism-ap-builder.html:3593–3610`) — Behavioral, emotional, feeding accommodations. Long table, triggered per comorbidity:

| Trigger | Accommodation |
|---|---|
| `comorbid.has('adhd_*')` | Extended time, preferential seating, chunked assignments |
| `comorbid.has('trauma') && traumaIncludeInIEP` | Trauma-informed protocols |
| `comorbid.has('epilepsy')` | Seizure action plan, post-ictal recovery |
| `comorbid.has('arfid')` | Safe-food permission, no staff pressure |
| `comorbid.has('pfd_chronic'/'pfd_acute')` | Extended mealtime, texture permission, nurse check with family; adaptive utensils and oral-motor/dysphagia protocols only with `pfdDomains.has('skill')` |
| `comorbid.has('pfd_suspected')` alone | "Feeding (evaluation pending)": extended mealtime, foods from home, nurse asks family about precautions |
| `adhd_suspected` without a confirmed presentation | "Attention (ADHD suspected, not confirmed)": seating, chunked work, movement breaks; no extended time |
| `S.feeding && !pfd && !arfid` | Preferred-food permission, extended time |
| `needsBehavior.has('pica')` | Environmental safety audit, direct supervision, emergency action plan |
| `needsBehavior.has('smearing')` | Toileting and hygiene support: private routine, scheduled breaks, matter-of-fact staff response, coordination with the medical bowel plan. **Discreet by audience** — framed as toileting/hygiene with no graphic label in the school record (the A&P note and ABA letter name it clinically; the IEP letter does not). |
| `needsBehavior.has('vocalDisruption')` | Individualized BSP, preferential seating, communication alternatives |
| `S.emotionalReg` | Calm-down space, break pass, de-escalation plan |
| `needsBehavior.has('boundaryViol')` | Structured peer activities, greeting procedures, BCBA consultation |
| `needsAdaptive.has('menstrualCare')` | Private location, proactive check-ins, task sequence, visual supports, staff training |
| `needsBehavior.has('rigidity')` | Advance warnings, visual schedule, first-then board, early dismissal |

**`accomAcad`** (`autism-ap-builder.html:3611–3616`) — Academic-domain accommodations triggered by SLD comorbidities:

| Trigger | Accommodation |
|---|---|
| `comorbid.has('ld_reading')` | Text-to-speech, audiobooks, extended time |
| `comorbid.has('ld_written')` | Speech-to-text, keyboarding, extended time |
| `comorbid.has('ld_math')` | Calculator, manipulatives, graph paper |
| `comorbid.has('ld_suspected')` | Interim extended time + chunking pending eval results |

**`accomMH`, `accomMHHeading`, `accomMHLead`: supports for anxiety, mood and OCD** (council 2026-12-29). Anxiety, OCD and depression no longer sit in `accomBeh`. They print as their own group directly after it, on all three surfaces (`IEP_SHARED_FIELDS` holds all three fields).

Why a separate group: these three supports are meant to be reviewed and stepped down, and the autism supports are not. In one list, a "reduce" clause on three lines colours its neighbours, and the Transition supports and Emotional regulation lines are neighbours.

| Piece | Trigger | What it says |
|---|---|---|
| Heading | any of the three | "Supports for Anxiety, Mood, and Obsessive-Compulsive Symptoms", naming only those ticked (depression alone reads "Supports for Mood and Energy"; the value is empty when none is ticked). Never "Short-Term" or "Reduce": a team told at the outset that a support is temporary may decline to write it |
| Lead | any of the three | "The supports below are meant to be reviewed and adjusted or reduced as the student improves, by the team with the family. This applies only to this group." Then one sentence naming the ongoing supports **this letter actually prints** (daily schedule, visual supports, advance notice of changes, transition supports, regulation supports): "...meet an ongoing need; a student doing well with them in place is a sign they are working, not a reason to remove them." The sentence is dropped when none prints. It never says "the other accommodations", because Safety supervision is itself written to be reduced |
| Anxiety | `comorbid.has('anxiety')` | One version (the `emotionalReg` split is gone). Supports that help the student take part: a brief break in an agreed quiet place with a planned return, a smaller first step, a new date whenever a deadline moves with the work still completed. Preschool has its own examples (goodbye routine, familiar adult nearby). "Calm-down space" and "advance notice" left this line: advance notice always prints elsewhere (`schedItem` or Transition supports), and an open-ended calm space under Anxiety works as escape |
| OCD | `comorbid.has('ocd')` | Extra time for a defined period, reviewed, "rather than left open-ended". A request that staff agree with the family, "and with the student's treating clinician where there is one", how to respond, "neither joining in nor stopping the student abruptly". A holding sentence until then: "respond calmly and briefly, in writing or visually if that helps". No discipline. "Alternative materials" and "reduced timed task pressure" were removed as open-ended avoidance |
| Mood and energy | `comorbid.has('depression')` | New. "during a period of low mood, shown at school by a drop in energy, participation, or work completion, or when the family reports a change": a temporary cut in the amount of work (expectations unchanged), catch-up dates, support to keep attending and taking part, a check-in about the school day with one named adult chosen with the student, and a stepped return |

Every line carries its own review request, "with the family at least as often as report cards or progress reports go home", because schools copy single bullets into the plan's accommodation grid, where the heading and lead are lost.

**Rules for anyone editing these lines** (`tests/unit.mjs` pins them):

1. No number and no interval. The maintainer's draft said "every 6 to 8 weeks"; no source supports it, so the review point is the school's own reporting cycle, which IEP, 504-only and preschool families all have.
2. Every step-down is the team's decision with the family, and a support can be stepped back up.
3. Nothing asserts that the student is in treatment, has a treating clinician, or is in a current episode. No click records these.
4. No instruction for staff to withhold reassurance or block a repeated action on their own. An autistic student repeats a question for many reasons, and staff cannot tell a compulsion from a checkbox.
5. No sentence saying that school accommodation worsens OCD. The evidence in hand is family data and a correlation `[hermida-barros-2024]`. The purpose is carried by "rather than left open-ended".
6. Nothing from the depression safety screen.
7. "Repeated actions", not "routine": this letter uses "routine" for autistic sameness.

**The A&P note carries a short form of the same group** (maintainer decision 2026-12-31). The note's own "Recommended IEP/504 accommodations" list (`generateNote()`, the block beginning `// Group 4: anxiety, mood and OCD`) dropped "flexible deadlines for anxiety-driven avoidance" and the calm-down space from its Anxiety line, gained OCD and Mood and energy lines, and prints the three under their own sub-heading, which states the review and that the autism supports above it are ongoing. It is written for the chart, so it is shorter than the letter and not a copy of it, but the seven rules above apply to it too (`tests/unit.mjs` pins them).

**Decided by council, 2026-12-29** (independent voices, three rounds, 15 runs: child and adolescent psychiatrist, ESE director, DBP attending, school psychologist, autistic parent reviewer). Final scores for the package were 88 to 91 of 100, below the 95 threshold, with no veto tripped. The evidence behind the direction of travel is `[conroy-2022]` (school staff commonly use avoidance-oriented anxiety supports) and `[hermida-barros-2024]`; neither is quoted in the letter. Owner rulings on the last splits: the ESE director chose the review phrase and the "Mood and energy" heading; the psychiatrist chose the holding sentence, the depression trigger, and "with support to keep attending and taking part" over "staying in class ... rather than being excused", which the parent reviewer showed could be used to refuse a needed absence. On the lead verb the council split three to two between "reviewed and reduced" and "reviewed and adjusted"; the maintainer settled it on 2026-12-29 as "reviewed and adjusted or reduced".

**Open questions for the maintainer** (raised by the council, not built):

- The Transition supports line had no in-line "ongoing" wording, so when that bullet was copied alone the lead's protection did not travel with it. **Maintainer, 2026-12-29: fixed.** The bullet now ends "This is an ongoing support and is not meant to be faded as the student does well."
- `visualItem` says visual supports reduce "transition anxiety". **Maintainer, 2026-12-29: leave it;** the lead already calls these supports an ongoing need.
- The counseling goal for depression says "coordinated with outpatient treatment". **Maintainer, 2026-12-29: leave it;** a diagnosis implies treatment. OCD had no counseling goal; **maintainer, 2026-12-31: OCD should get access to counseling**, so the counseling block now lists "support with obsessive-compulsive symptoms during the school day, keeping to the response agreed with the family and coordinated with outpatient treatment" (support and a consistent response, not school-run exposure work). The sentence itself was drafted in a Claude session; a code review then pointed out that it states treatment and an agreed response as facts where the OCD accommodation line hedges both ("where there is one", "Until that is agreed"), and **the maintainer chose to keep the wording as written (2026-12-31)**. `tests/unit.mjs` pins the whole goal.
- The Emotional regulation line keeps its calm-down space and no-penalty break pass with no planned return. The psychiatrist and parent reviewer both said to leave it: it serves recovery from overload, not avoidance.
- Whether the OCD extra time needs a note that statewide-test accommodations are a separate team decision.
- The depression line uses school-age wording ("assignments") on a preschool letter. **Maintainer, 2026-12-29: acceptable.**
- Controlled seizures and mild sleep problems. **Maintainer, 2026-12-31: both lines always print.** Controlled seizures can become uncontrolled, and a sleep problem mild enough to leave out would not be ticked.
- Active catatonia has no accommodation line. **Maintainer, 2026-12-31: intended.** It is a major psychiatric condition and the school follows the treating psychiatrist's recommendations, not this letter's.
- A nonverbal student with no Communication need ticked gets the full Language line, which mentions writing. **Maintainer, 2026-12-31: intended.** Being nonverbal does not mean the student cannot write.

### 10.13 Specifier edge cases

**`suspectedIDNote`** (in `_iepLetterContent()`): If `specifiers.has('withSuspectedID')` or `withSuspectedGDD` AND `cogDataSource !== 'priorExternal'`, the letter appends:

> *"Educational eligibility under the Intellectual Disability category should not be assigned on the basis of this physician letter alone. A comprehensive psychoeducational evaluation is required per IDEA..."*

This protects against schools assigning ID eligibility based on a "suspected" clinical impression — an inappropriate use of the letter that the language explicitly redirects. When **only** `withSuspectedGDD` is set, the note uses separate wording: no ID category, and it asks for a comprehensive standardized developmental assessment (not a screener) instead of an IQ battery and achievement testing. The both-set state (unreachable through the UI mutex) keeps the ID wording.

**GDD-marked letters (`gddMarked`).** GDD specifiers are age-gated to toddler/preschool and the IEP letter is hidden for toddlers, so on this letter `withGDD || withSuspectedGDD` means a preschooler with global delay. The gate is the specifier, not `ageGroup` alone (maintainer decision 2026-09-22: a preschooler without marked GDD keeps the default wording). When set:

- **`evalDomains`** — the "The evaluation should include assessment of…" sentence on the no-plan branch becomes a request for a comprehensive developmental evaluation across the five areas §300.8(b)(1) names (cognitive, communication, physical, social or emotional, adaptive) with a standardized developmental instrument, plus behavioral and sensory assessment. "Academic achievement" is dropped.
- **`ddConsider`** — on **non-rule-out** letters, on the no-plan and 504 branches, a paragraph asks the team to also consider the Developmental Delay category (§300.8(b); Fla. Rule 6A-6.03027) so one evaluation covers both Autism and Developmental Delay. "was identified" for `withGDD`, "is suspected" for `withSuspectedGDD`. Rule-out letters don't get it because their eligibility-candidate list already carries Developmental Delay. The IEP-in-place branch doesn't get it either: a preschooler with an IEP usually already holds one under a category.
- **`psychoed`** service block — developmental version (§10.11 table).

Both `evalDomains` and `ddConsider` are in the invariants lane's `IEP_SHARED_FIELDS`.

**`idDocPrompt`**: If `specifiers.has('withID')` is true but `hasID() === false` (no severity selected in `cogProfile`), the letter shows an in-letter prompt to the clinician to select severity before sending. This catches the failure mode where the clinician checked the specifier checkbox but didn't complete the severity dropdown.

### 10.14 The `schoolSvcManualOff` tracking

`schoolSvcManualOff` records the services the clinician manually turned off. When state changes re-trigger auto-recommendations, services in this Set are *not* re-added even if their auto-recommendation condition still holds. (Which services were *auto*-recommended is shown only by the on-screen `.svc-auto-badge` next to the checkbox; no state field tracks it, because nothing reads it.) This mirrors the §9 `syncABATargetsFromNeeds()` add-only philosophy: respect clinician curation over recomputed defaults.

### 10.15 Psychoeducational-evaluation auto-recommendation

`syncSchoolSvcFromNeeds()` (`autism-ap-builder.html:6178`) holds the full needs→school-service auto-population mapping (it is the source of truth for which need adds which service). **The whole function early-returns for toddlers** (IDEA Part C — no Part B school services to auto-populate; Unit 7); the per-trigger `ageGroup !== 'toddler'` clause on the academic trigger below is retained as documentation-in-code and defense-in-depth. The `psychoed` service is auto-recommended from **three** triggers, which the `schoolSvc` Set dedupes to a **single** recommendation regardless of how many fire:

1. `S.academic` **for preschool and up** — a flagged academic/learning concern is, for a school-age child, primarily an IDEA matter; its highest-value action is the district's psychoeducational-evaluation request (the 60-school-day obligation). Toddlers are excluded: they are served under Part C (Early Steps), not a Part B psychoed eval.
2. `comorbid.has('ld_suspected')` — suspected SLD pending evaluation.
3. School-age-and-up with hyperlexia (`hasHyperlexia()`).

The single `schoolSvc.psychoed` entry then drives the recommendation in both the note (School / Educational Supports block) and the IEP letter (eval-request paragraph + the §10.7 `psychoed` service block) with no per-surface duplication.

**GDD-marked (`withGDD` or `withSuspectedGDD`, preschool by age gate):** the note's `psychoed` bullet becomes "Developmental evaluation recommended" (standardized developmental evaluation across cognitive, communication, motor, social-emotional, and adaptive domains, in place of IQ and achievement testing; feeds Developmental Delay eligibility), and the FDLRS bullet asks for a "developmental" rather than "psychoeducational" evaluation. Same gate as the IEP letter's `gddMarked` (§10.13).

The `S.academic` trigger is **distinct from** the `'academics'` ABA-target FAPE gate (§9.2), which stays toddler/preschool-only: the academic *concern* drives a school evaluation, never a school-age medical-ABA target (academic instruction is the district's FAPE obligation, not billable medical ABA).

---

## 11. Known fragile areas

This section inventories every `// WARY:` comment in the source, plus other structurally fragile code paths. A `// WARY:` marker means the maintainer believes the code works but is built on an approach they don't fully trust — read the comment carefully before modifying.

To enumerate `// WARY:` comments at any time: `grep -n "WARY:" autism-ap-builder.html`.

**Scope of this section.** §11 documents the *current* fragile state plus the maintainer guardrails ("do not 'fix' this by doing X") that protect each one. It is deliberately **not** a changelog: which PR introduced or revised a guard, the council vote behind it, and any reversal history live in git commit messages, not here. When a guardrail changes, edit the invariant in place and let the commit record why.

### 11.1 `v3()` silent fallback (`autism-ap-builder.html:1305`)

Detailed in [§8.4](#84-wary-silent-fallback-risk-in-v3). Summary: verbs missing from `V3_MAP` produce ungrammatical output for `pronouns: 'they'` patients with no UI signal — only a `console.warn` clinicians never see.

### 11.2 `syncABATargetsFromNeeds()` add-only contract

Documented in [§9.2](#92-aba-target-population--syncabatargetsfromneeds). Add-only by design, with two narrow exceptions: rigidity always follows B2, and `ABA_TARGET_SUPPORT` takes back a B1/B2 target only when the sync added it itself and its support is gone (maintainer decision 2026-11-14). CLAUDE.md reinforces: no removal logic beyond that table. The fragility: a maintainer who sees a target re-added on every render might "fix" the perceived bug by adding broader removal, breaking clinician curation; or might widen `ABA_TARGET_SUPPORT` to a target the clinician commonly ticks by hand. Any removal must stay gated on `S.abaTargetsAuto`, so a target the clinician touched is never taken back. The inline comments exist to head off both changes.

### 11.3 Safety-flag asymmetry (§7.7 open question 2)

`ruleABA`'s safety trigger and `_abaContent`'s urgency-clause flags are computed from different state combinations. Both produce reasonable output, but they could disagree — a patient could trip the ABA rule's safety needs while the letter's urgency clause stays silent, or vice versa. Worth a council pass before any refactor of safety handling.

### 11.4 `rulePsychiatry` "severe behavior" (resolved 2026-11-20)

No longer fragile. The undefined "severe behavior + age school+" trigger was removed on the attending's decision of 2026-11-20: aggression or self-injury refers to psychiatry only after an alpha-2 agonist and two first-line antipsychotics have failed, selected as the `behavior_rx_failure` reason in section 5 (§7.2 rule 10). A unit case checks that aggression or self-injury alone adds no referral at any age. The section number is kept so older cross-references still resolve.

### 11.5 Reasons-array string contract (§7.7 open question 3)

`rule*().reasons[]` strings are comma-joined into letter prose with no format contract — a contributor pushing a sentence-cased string with trailing punctuation will produce malformed letter output. No automated check.

### 11.6 Floor-effect warning for screener + young (`toggleCogDataSourceVisibility`)

When `S.cogDataSource === 'screener'` AND `S.ageGroup ∈ {toddler, preschool}`, a passive italic note appears below the cogDataSource group. It covers two distinct concerns honestly, because the GDD-tier screener label spans both developmental screeners (ASQ-3, SWYC, DAYC-2 Screener) and an IQ screener (KBIT-2R if age 4+):

1. **Preliminary-nature (all screeners)**: brief screening results at this age are best treated as preliminary pending formal developmental assessment yielding an objective developmental quotient (DQ).
2. **Floor-effect (IQ screeners specifically)**: brief IQ screeners (KBIT-2R) have documented floor effects under age 5 (`[pitts-mervis-2016]`).

Informational only — it does not block the selection or alter the bridge. Clinically, a young screener result cannot reliably distinguish BIF from mild ID/GDD (`[aacap-id-practice-parameter]`); the correct documentation is the GDD-suspected pathway, which the tool supports.

**Maintainer note**: the warning is rendered by `toggleCogDataSourceVisibility()` from the conjunction of `S.cogDataSource` and `S.ageGroup`. Any new entry path that mutates either field must call it for the warning to track. Currently called from the cogProfile / cogDataSource / ageGroup change handlers (both select and deselect paths).

### 11.7 BIF asymmetry — intentional design (`autism-ap-builder.html:4407`)

`bridgeCogProfileToSpecifier()` auto-bridges ID-tier selections to `withID`/`withSuspectedID` and GDD-tier to `withGDD`/`withSuspectedGDD`, but does **not** auto-bridge `borderline` to `withBIF`, and there is no `withSuspectedBIF` specifier. Both asymmetries are intentional.

**Rationale**: BIF (R41.83) is a DSM-5-TR clinical-attention category, not a developmental-disability diagnosis. An auto-bridge would assert a contested call the literature does not support (`[greenspan-2017]`). The clinician selects `borderline` to record cognitive profile; `withBIF` must be checked manually as a deliberate documentation choice. A "suspected BIF" variant would weaken an already-contested category.

**Load-bearing invariants** (each protects against a specific silent-failure mode):

- **withBIF gate.** `bifSpecifierAllowed()` returns `S.cogProfile==='borderline' && !!S.cogDataSource` — a single predicate referenced by `toggleBifSpecifierGate()`, the bridge's `preserveBif` guard, and `withBifSourceQualifier`, so the consumers cannot drift. It enforces what the auto-bridge enforces for other tiers: a data source must be on file before the diagnosis is asserted. The gate manages row visibility (shown whenever cogProfile is borderline — a looser condition than the allow-predicate, so the contextual hint can walk the clinician through the remaining source step), checkbox enable/disable (follows `bifSpecifierAllowed()`), and state cleanup (removes a stale `withBIF` when the gate closes). A fail-closed handler reverts a `withBIF` `change` that slips past the disabled attribute.
- **preserveBif guard.** `bridgeCogProfileToSpecifier()` clears every key in `COG_SPEC_EXCL` at entry. Without a guard, every bridge re-fire (cogDataSource change, adaptiveStandardized toggle, ageGroup change with cogProfile still borderline) would silently uncheck a manually-set `withBIF`, because the no-auto-bridge branch re-adds nothing. The fix: capture `preserveBif = cogVal==='borderline' && S.specifiers.has('withBIF')` at entry and re-add `withBIF` after the clear, gated by `bifSpecifierAllowed()`. Switching cogProfile *away from* borderline correctly drops `withBIF`.
- **Tier-transition guard.** The cogProfile change handler classifies by **instrument family** (`iq` vs `dev`), not ICD tier: `borderline` groups with `id_*` (`iq` — WISC/DAS/SB/WPPSI); `gdd_*` is `dev` (Bayley-4/Mullen/Griffiths/DAYC-2). The stale-cogDataSource guard fires on `iq↔dev` crossings only (including `BIF↔GDD`) and stays quiet on within-family moves like `id_mild→borderline`. Without this, switching `gdd_mild` (comprehensive = Bayley-4) to `borderline` would silently relabel the persisted selection as comprehensive = WISC-V.
- **Teardown symmetry.** `updateAgeBasedVisibility` has three cogProfile-teardown branches (idCogGroup, gddCogGroup, bifCogGroup); all three must call `clearIdGddEvidenceFlags()` after clearing `S.cogProfile`. Omitting the call lets stale `cogDataSource` / `adaptiveStandardized` flags silently auto-confirm the *next* selected cogProfile. Mirror this when adding any future teardown branch.

**Source variants.** The **specifier line** has four output variants, all routed through `applySpecLabelTransforms()` → `withBifSourceQualifier` (§11.12). The **clinical summary** now carries a parallel four-branch qualifier of its own (`bifSummaryClause()`) — it was previously source-blind, asserting "in the borderline intellectual functioning (BIF) range" identically for a KBIT-2R and a WISC-V, and it renders whether or not `withBIF` is checked. Both four-branch maps must be updated together if a fifth `cogDataSource` value is ever added: bare for `comprehensive` and `priorExternal` (priorExternal additionally appends a "per prior outside evaluation; supporting records not available for direct review" attribution — see §11.15), a "brief screening only" qualifier for `screener`, and a "clinical impression only" qualifier for `clinical`. No path produces bare BIF with no source on file.

**The ID-risk state (`bifIdRisk()`, added 2026-07-20).** A borderline call resting on a **screener** or a **clinical impression** has not excluded intellectual disability: comprehensive testing may land in the ID range, and even a confirmed borderline score can support ID when a standardized adaptive measure is impaired (DSM-5-TR weights adaptive functioning and reads the 70-75 band with its measurement error). `bifIdRisk()` returns true for exactly those two sources and drives three things — the clinical-summary clause (`bifSummaryClause()`), a follow-on caveat sentence (`bifIdRiskSentence()`), and the confirmatory cognitive/adaptive evaluation referral (its own paragraph in Diagnostic Workup, reached via `hasCogEvalReferral`, which also opens the section and can retitle it `COGNITIVE / ADAPTIVE EVALUATION`).

It is **derived only** and does not disturb the asymmetries above: it sets no specifier, is not a bridge target, and `currentClinicalPathway()` still returns `specKey:null` for borderline. It is deliberately *not* modelled as `withSuspectedBIF` or as `withSuspectedID` — the note says ID is *not yet excluded*, which is weaker and more accurate than *suspected*. The `comprehensive` and `priorExternal` sources are excluded (nothing left to confirm; prior-external has its own attribution path per §11.15). Locked by `bif-screener-id-risk` (fires) and `bif-comprehensive-established` (must not fire) in the golden lane, plus seven `bifIdRisk` unit cases including a derived-only invariant assertion.

**Maintainer note**: do not "soften" any of this by adding `else if(cogVal==='borderline') toCheck='withBIF'` to the bridge, by introducing `withSuspectedBIF`, or by adding an inline-source selector to the checkbox row. The no-`withSuspectedBIF` rule is intentional (`[greenspan-2017]`). When adding a new BIF spec-label consumer, route it through `applySpecLabelTransforms()`. The BIF age-gate (hidden for toddler/preschool) couples with these guards so BIF is only documentable for older patients and only as a deliberate choice.

### 11.8 Smart-quote injection risk (CLAUDE.md "Critical constraints")

Per CLAUDE.md: smart/curly single quotes (U+2018, U+2019) must never appear in JS string literals — they cause an "Invalid or unexpected token" syntax error and silently break the entire script with no console output. Triggered most often by a clipboard paste, an editor with smart-quote autocorrect, or an AI edit that smartens quotes. Recovery is the PowerShell replace documented in CLAUDE.md.

### 11.9 Em-dash injection in prose (CLAUDE.md "Critical constraints")

Generated note prose must avoid em dashes (`—`); they are permitted in structural section headers but read as overwritten in clinical prose. Easy to introduce when adding new prose generators.

### 11.10 Box-drawing characters in JS literals (CLAUDE.md "Critical constraints")

The `─` (U+2500) and `═` (U+2550) characters in the note output's section dividers are intentional. Replacing them with ASCII `---` would change every divider in clinical output and degrade the visual structure clinicians rely on.

### 11.11 GDD severity injection — adjective vs comma form

F88 has no severity sub-coding in ICD-10, so the prose adjective ("mild" / "moderate" / "severe") is the only place GDD severity surfaces in output. Two helpers (declared just above `SPEC_LABELS`):

- `gddSevWord()` — returns the severity word from `S.cogProfile` (`gdd_mild` → `'mild'`); returns `''` for the unspecified `gdd` bucket so the fallback prose stays clean.
- `withGddSev(label)` — inserts the adjective before the literal `"Global Developmental Delay"` in any spec-label string. Used at the three spec-label consumers.

The F88 dx lines in `generateNote()` use the **comma form** (`Global Developmental Delay, mild (F88)`) to match the ID dx-line cadence; the spec-label strings use the **adjective form** (`with mild Global Developmental Delay`) because it reads more naturally in running prose.

**Maintainer note**: do not turn this into a `withGDD_mild`/`withGDD_moderate`/`withGDD_severe` proliferation in `SPEC_LABELS`. Severity is derived from `cogProfile`, not the specifier — keyed labels would break that single source of truth. If a future change adds a new spec-label consumer for GDD, route it through `applySpecLabelTransforms()` (§11.12).

### 11.12 Spec-label transforms — unified pipeline

All three spec-label consumers (A&P note, ABA letter, IEP letter) run their per-specifier labels through a single helper `applySpecLabelTransforms(k, label)`, which composes three transforms in order:

1. `withGddSev(label)` — adjective severity injection for GDD (§11.11).
2. `withBifSourceQualifier(k, label)` — appended parenthetical on `withBIF` for `screener` / `clinical` sources, plus the priorExternal attribution (§11.15).
3. `withLowAvgQualifier(k, label)` — appended parenthetical on `withoutGDD` when `cogProfile==='lowAverage'` and `ageGroup` is toddler/preschool.

Transforms are additive (concatenation, not text-replacement) so the underlying `SPEC_LABELS` / `abaSpecMap` / `specMap` strings remain the single source of truth. Each short-circuits when its key or state preconditions aren't met.

**Maintainer note**: when adding a new spec-label consumer, route it through `applySpecLabelTransforms()` rather than calling the `SPEC_LABELS` lookup directly. When adding a new transform, register it inside `applySpecLabelTransforms()` rather than wrapping the consumers individually — consumer-level wrapping is what the original audit found unmaintainable.

### 11.13 BIF + impaired-adaptive cross-check

A passive informational hint fires in the adaptive section when `cogProfile==='borderline'` is paired with adaptProfile ∈ `{mildlyImpaired, moderatelyImpaired, severelyImpaired}`. It surfaces the differential-zone question the literature (`[aacn-2020]`; `[wexler-2023]`) makes most active for the BIF call: there is no meaningful adaptive-function gap between FSIQ 70–79 and 80–89, so adaptive impairment paired with borderline IQ is exactly the population where the BIF vs mild ID call is live.

**Behavior**:
- Fires only on the three impaired adaptive levels. `belowPotential` is excluded — it implies the clinician has already attributed the adaptive gap to a non-cognitive cause (Level 1/2 ASD pattern).
- Auto-hides when the predicate becomes false. No dismiss-and-record mechanism (matches the floor-effect-warning pattern).
- Severity word interpolated from adaptProfile via `IMPAIRED_ADAPTIVE_WORDS`.
- Text names alternative causes (ADHD, mood, trauma, informant variability) so it reads as informational, not prescriptive.

**Wiring**: `toggleBifAdaptiveCrossCheck()` is called from the end of `bridgeCogProfileToSpecifier()` (which fires on cogProfile / cogDataSource / ageGroup / adaptiveStandardized / adaptProfile changes), the `adaptProfile` change/deselect handlers, and the DOMContentLoaded init.

**Visual**: gray italic on a warm-cream background with a yellow-amber left-border accent — same family as the floor-effect warning, with the border distinguishing a clinical recommendation from pure information. The two cannot co-fire (floor-effect requires `young`; this requires `borderline`, gated to `older`).

**Maintainer note**: do not extend the predicate to `cogProfile==='lowAverage' + impaired adaptive`. The AACN/Wexler argument applies there empirically, but lowAverage doesn't land in R41.83 and the clinical question shifts ("lowAverage vs mild ID via adaptive criterion") — different question, different hint text. Separable future work.

### 11.14 ID vs GDD predicate split

The `confirmable` predicate at [autism-ap-builder.html:4559](../autism-ap-builder.html#L4559) is two predicates, intentionally:

- `confirmableId = cogSourceSupportsConfirmation() && hasFormallyImpairedAdaptive() && adaptiveEvidenceConfirmed()`. DSM-5-TR ID criteria require cognitive deficit + adaptive deficit + developmental onset; enforced via cogSource (comprehensive or priorExternal) + adaptive-impaired + standardized-adaptive evidence (consistent Vineland-3/BASC-3 in priorTesting OR the clinician-attested checkbox).
- `confirmableGdd = cogSourceSupportsConfirmation()` — looser. F88 GDD applies when ID cannot be reliably assessed (typically under 5); adaptive deficits are typical but not strictly required by DSM-5-TR/AACAP, and a comprehensive developmental battery (Bayley-4, Mullen, Griffiths, DAYC-2) is sufficient on its own to drop the provisional framing. (Bayley-4 itself includes adaptive subscales, so the old combined predicate was partly redundant here.)

Provenance: PR-G.

**The evaluation-referral prose is tiered the same way (fixed 2026-07-20).** The comprehensive-evaluation paragraph in Diagnostic Workup names the instruments the receiving evaluator should use, and it now branches on which specifier fired:

- `withSuspectedGDD` → **developmental** tier: a single required component, "comprehensive standardized developmental assessment (e.g., the Bayley-4, the Battelle Developmental Inventory 3rd ed., the Mullen Scales of Early Learning, or Griffiths III)", with the ASQ-3 / SWYC named as the insufficient screeners, and eligibility phrased for GDD alone. **No adaptive measure is required or mentioned** — this matches `confirmableGdd` above (a comprehensive developmental battery alone is sufficient; adaptive is informative but not criterial per DSM-5-TR/AACAP, and instruments like the Bayley-4 already carry adaptive subscales). The requirement, not just the instrument list, is tier-specific: the pre-2026-07-20 shared paragraph asserted "both components" for GDD as well, contradicting the app's own rule and reading to a receiving evaluator as blocking the diagnosis pending a test that is not actually required (David, 2026-07-20).
- `withSuspectedID` → **IQ** tier, unchanged: WISC-V / WPPSI-IV / DAS-II / SB-5, KBIT-2R as the insufficient screener, eligibility phrased for ID alone.
- Both set at once is not reachable through the UI mutex but is reachable in state, so it degrades to the IQ text plus a sentence noting a developmental instrument satisfies component (a) in the younger age range.

The bug this fixed: one shared paragraph asked for an IQ battery and named the KBIT-2R even when the child was a toddler or preschooler screened with an ASQ-3 — clinically wrong instruments for the age, and it contradicted the tier vocabulary the rest of the app already used (form labels, data-source popovers, the IQ/dev tier-transition guard). Tier follows the **specifier**, not `ageGroup`: the UI already age-gates the cogProfile tiers, and the specifier is what the prose is about. Locked by `suspected-preschool-gdd` (developmental) and `suspected-id-school-age` (IQ) — the latter added with this fix, because no fixture previously set `withSuspectedID` at all and the IQ arm was silently unpinned.

**Maintainer note**: do not collapse `confirmableId` and `confirmableGdd` back into a single `confirmable`, and do not re-merge the two referral instrument lists. The asymmetry is load-bearing. If a future change adds a third tier (e.g. `confirmableBif`), follow the pattern — extract the predicate, name it explicitly, route the cogVal branch through it.

### 11.15 BIF priorExternal attribution

`withBifSourceQualifier` at [autism-ap-builder.html:1513](../autism-ap-builder.html#L1513) appends a priorExternal attribution when `cogDataSource === 'priorExternal'`:

> `"(per prior outside evaluation; supporting records not available for direct review at this visit)"`

This mirrors the `priorExtAttribution` pattern used for the ID/GDD F70/F71/F72/F88 dx lines (~line 1716). Without it, a BIF call grounded in an outside report produces bare prose indistinguishable from one grounded in a same-visit comprehensive battery. Provenance: PR-G.

**Maintainer note**: BIF prose has four output variants (bare for comprehensive, screener qualifier, clinical qualifier, priorExternal attribution). When adding a fifth cogDataSource value, add the corresponding branch in `withBifSourceQualifier` rather than letting it fall through to bare prose.

### 11.16 Pill/bridge convergence

`currentClinicalPathway()` is the single predicate behind both the pathway pill (rendered at the top of the Cognitive Profile section) and the auto-bridge. It returns a `specKey` field on every shape (`'withID'`, `'withSuspectedID'`, `'withGDD'`, `'withSuspectedGDD'`, `null` for BIF/unknown, `'withoutID'`/`'withoutGDD'` for normal-range-by-age); `bridgeCogProfileToSpecifier()` derives the specifier from `currentClinicalPathway()?.specKey` rather than duplicating the decision tree, and the adaptProfile change handler fires the bridge. One predicate, two consumers, zero drift — the pill and the auto-bridged specifier checkbox cannot show two disagreeing summaries of the same clinical picture.

**Known residual**: manual specifier overrides remain volatile under adjacent control changes (clinician unchecks `withID` to assert `withSuspectedID`, changes adaptive, the auto-bridge re-overrides intent). Addressed by `S.specifiersManuallySet` and three release paths: uncheck the pin, the "Re-sync with pathway" button on the pill, or a cogProfile change (clears all pins).

**Maintainer note**: when adding a new cog/adaptive predicate that affects the bridge, extend `currentClinicalPathway()`'s `specKey` return rather than adding inline logic in `bridgeCogProfileToSpecifier()`. The single-predicate property is load-bearing.

### 11.17 Archetype presets — in-visit quick-start scaffolding

A "Quick start" bar at the top of `.left-panel` offers six one-click archetype presets plus a composable `+ADHD` modifier, to cut in-visit entry cost. The engine — `PRESETS`, `MODIFIERS`, `formHasInput()`, `applyPreset()` — is defined just after `setByPath()`.

**Mechanism.** `applyPreset(key, opts)` does **not** assign `S` directly. While it runs, `render()` is suspended (the `renderSuspended` flag) and fires once at the end, so a preset costs one re-render rather than one per control. It `.click()`s the real form controls (radios by `name`+`value`, set-membership checkboxes by `data-key`+`value`, langModifier chips by `mod_<key>` id), so every existing change-handler side effect fires — the cog→specifier bridge, `syncCommNeedsFromLangLevel`, `syncABATargetsFromNeeds`, `syncSchoolSvcFromNeeds`, the `.is-on` selection classes, and `render()`. A preset can never diverge from the hand-click code path because it *is* the hand-click code path. Each click is guarded (`!checked` for inputs, `!S.langModifiers.has()` for chips) so it can't toggle an auto-populated selection back off. `reset:true` (default; archetype buttons) calls `clearAll({confirmed:true})` first, gated by a `formHasInput()` confirm; `reset:false` (the modifier button) overlays without clearing.

**Cross-preset invariant (the load-bearing rule).** No preset sets the diagnostic determination: `diagStatus`, `asdLevelSC`, `asdLevelRRB`, `criteriaA`/`criteriaB`, `criteriaC`/`D`/`E`, and `ev.*` are never touched. The clinician affirms every diagnosis-determining call, every time. Only the two early-workup presets (`p1`/`p2`) set `cogProfile='unknown'` — an explicit *non*-assertion driving the "awaiting comprehensive battery" pathway (leaves `S.specifiers` and `S.specifiersManuallySet` empty — no auto-pin). No preset sets a specific cognitive tier; higher-support presets (`p4`/`p6`) leave `cogProfile` blank rather than presume ID.

**What presets set vs. derive.** Presets set *findings* only — age, language baseline, need clusters, common ABA targets, and `insuranceType='medicaid'` (the population default). Therapy referrals (§7), school services (`syncSchoolSvcFromNeeds`), and additional ABA targets (`syncABATargetsFromNeeds`, add-only, §9.2) auto-derive. `therapyStatus` is left blank — it asserts the child is *already in* therapy, which is a finding, not a scaffold. Pre-staged `abaTargets` set while the ABA params section is hidden (no `diagStatus`) survive and display once the clinician affirms a confirmed diagnosis.

The six-plus-one membership is council-ratified, grounded in national autism epidemiology for a majority-Medicaid specialty clinic (`[cdc-addm-2022]`; references.md §7): co-occurring ID ~37–40%, ADHD ~40–60%, ~25–30% minimally verbal — so the "verbal, no-ID, Level 1" stereotype is not the plurality here, and higher-support / language-delayed early-eval archetypes carry more weight than in a commercial-insurance clinic.

**Maintainer note**: do **not** add `'echolalic'` to any preset's `mods` array — `toggleMod('echolalic')` auto-checks DSM criterion B1 (§4.4), which would silently violate the cross-preset invariant. Only side-effect-free langModifiers belong in `mods`; the code carries a `WARY:` marker at the `mods` loop. Retuning a preset is pure data in the `PRESETS` map, but re-confirm it sets no diagnosis-determining field. Membership is council-ratified; button *ordering* should follow observed frequency.

---

## 13. Recommendations for Primary Care

A fourth output, written for a fourth reader: the child's primary care clinician. It is a short owner-tagged list of what to do, what primary care can manage without this clinic, whether this clinic expects the child back, and what should bring the child back. The purpose is to make routine DBP follow-up unnecessary where it is not needed, so those visits go to new children. Like the note, the ABA letter and the IEP letter, its wording is its own: do not share prose with the other three surfaces (CLAUDE.md, audience rule).

Code: the block headed `RECOMMENDATIONS FOR PRIMARY CARE` in `autism-ap-builder.html` (`PCP_DEFS`, `pcpCtx()`, `pcpBuild()`, `pcpSections()`, `pcpFollowUpLines()`, `generatePCPPlain()`, `generatePCPHTML()`, `pcpPruneEdits()`). Tests: unit cases named `pcp: ...`, fixtures `tests/fixtures/pcp-*.mjs` with `.pcp.txt` goldens, and the browser round trip.

### 13.1 Placement: a tab that also feeds the note

| Piece | Where | What it is for |
|---|---|---|
| Inputs | Form section 10, "Follow-up & Primary Care" | The follow-up plan radios (`dbpFollowUp`), the Return to Clinic interval (moved here from section 9, same field and id), the clinician's own lines (`pcpExtra`), the "Plan not yet discussed with the family" box (`pcpNotDiscussed`), and the "Add the list to the A&P note" box (`pcpInNote`) |
| Workspace | Output tab "PCP Recs" (`tabPCP`, always visible) | Every row the selections produce, each with a leave-out and a move-up button; its own copy bar (rich for Word, plain for Epic, "Undo my edits"). A button lights (`.is-on`) only for an edit: a left-out line or a moved line, never the default. Because edits here also change the note, section 10's folded heading counts them ("2 lines left out · 1 moved up"). Like every output tab, it opens at its top |
| Note section | `── Recommendations for Primary Care ──`, after the last problem block and directly above `RETURN TO CLINIC` | The finished list, live. Present only when `pcpInNoteActive()`: a plan is chosen and `pcpInNote` is on. The rich copy bolds its group labels (`generateRichHTML` matches them against `pcpSections()`), as the tab does |

Why a hybrid. The list is used last, when the plan is settled and the question is follow-up, so it has to be read with the note (it lands in the note, and the tab says so). It also needs room the note preview cannot give: per-row controls and left-out rows that stay visible so they can be put back. A note-only section would have had nowhere to put those; a tab-only list would have left the note's Return to Clinic line free to contradict it.

Why above Return to Clinic and not at the top of the Plan. The follow-up lines and the return visit are one statement and are read together; consult notes conventionally end with recommendations and follow-up; and the top of the Plan is where a payer reads ABA medical necessity. A clinician who wants the list first pastes it from the tab.

Why the note changes only after a plan is chosen. "No routine DBP follow-up" is a disposition. Printing it, or anything that implies it, without the clinician choosing it would put a clinical decision in the chart that nobody made. With no plan chosen the note is byte-identical to the note before this feature (every pre-existing golden is unchanged), and the tab shows the draft with a brace stop where the follow-up line goes.

### 13.2 Generation rules

A row prints only while its `on(c)` test holds, and every test reads a selection. An empty form produces no row. No row restates a diagnosis (unit lane). Typed text is never echoed into a generated row: the `labs` row prints because the labs box is not empty, and does not repeat what is in it.

Each action row is `Timing: action.` The list is a letter addressed to the PCP, so the PCP's own rows lead with their timing (`lead`: "At the next visit:", "In 4 to 6 weeks:", "At well visits:") and do not name the PCP; a family row names the family in its sentence ("The family should ...") and this clinic's own rows lead with "From our clinic:". Every action still carries an `owner` in the table (unit lane), as the record of who is responsible; it is not printed (redraft and council, 2026-12-07). A timeframe is printed only when the note already states one or a guideline gives one; otherwise the row names the visit ("next visit") and no number (§13.6).

| Row id | Group | Prints when | Owner, timeframe |
|---|---|---|---|
| `therapyStart` | act | any of ABA, SLP, OT, PT, PCIT, psychotherapy, social skills is included (`referralIncluded`) and is not already under way (`therapyStatus` unset). ABA is listed only with a confirmed diagnosis; preschool social skills is skipped (the note says "refer at a future visit") | PCP, next visit |
| `referrals` | act | any of genetics, audiology, neurology, psychiatry, GI, sleep study is included, or both FASD flags are set (ophthalmology). Adds "genetics orders the testing" with genetics, and an urgency sentence with ongoing regression | PCP, next visit |
| `earlySteps` | act | `referralIncluded('earlySteps')` | PCP and family, now |
| `fdlrs` | act | `referralIncluded('fdlrs')` | Family, now |
| `schoolEval` | act | Part B age and `schoolDoc` is `iep_needed`, or `neither` outside a private placement. The 60-day clause prints only for `iep_needed`, where the note already prints it | Family, now |
| `gaitRecheck` | act | `gaitFindings().observeOnly`, plan is not `dbp`, and no return visit typed (`rtcVisitPlanned()` false). With a typed interval the note times the recheck to the DBP return, and while DBP follow-up continues the note leaves the owner as a fill-in, so in both cases the row does not print | PCP, next well visit, no later than 12 months |
| `eeg` | act | `referralIncluded('eeg')` | DBP |
| `labs` | act | the labs box holds text | DBP |
| `sibling` | act | `ag` has `sibling` | PCP, well visits |
| `transition` | act | `ag` has `transition` | PCP, now (teen and older) or starting in early adolescence |
| `safety` | act | `safety` has `elopement_counsel` or `water_counsel` | PCP, well visits |
| `sleepRecheck` | act | the sleep disorder is a problem in the plan (the note's own plan carries the 4 to 6 week clock). The sleep-study clause is dropped when a sleep study is already referred | PCP, in 4 to 6 weeks |
| `mood` | act | depression in the plan **and** plan is `pcp`. The row names the PCP as owner, so it does not exist until the hand-back is chosen; under `dbp` the recheck is open work with this clinic. Adds "even if the psychiatry visit has not yet happened" when a psychiatry referral is in the list | PCP, in 4 to 6 weeks, sooner if mood worsens |
| `tGdd` | act | a GDD specifier. "Repeated" with `withGDD`, "completed" with `withSuspectedGDD` (a child with suspected delay may never have been tested). The id dates from when this was a re-referral trigger; ids are saved values, so it was not renamed | PCP, at school entry |
| `sleep` | manage | a sleep concern or sleep-disorder comorbid that is **not** a problem in the plan (no clock) | primary care |
| `gi` | manage | GI disorder in the plan | primary care |
| `growth` | manage | a feeding disorder or ARFID in the plan, confirmed or suspected (two wordings) | primary care |
| `adhd` | manage | a confirmed ADHD presentation in the plan. The start of primary care prescribing is a `{now, or the date DBP confirms a stable dose}` stop, because this clinic adjusts the dose until it is stable and the tool cannot know whether that has happened. The stimulant side-effect sentence prints only with confirmed autism | primary care |
| `antipsychotic` | manage | `antipsychoticRx` ticked (section 10), with a diagnosis status. The note prints a matching `ANTIPSYCHOTIC MEDICATION` section (§13.5). The start of primary care prescribing is the same `{now, or the date DBP confirms a stable dose}` stop as the ADHD row | primary care |
| `painSource` | manage | language level is nonverbal or single words, with a diagnosis status. Not for a child who speaks: the sentence opens "Because the child cannot easily tell you about pain" | primary care |
| `cycle` | manage | the "Patient menstruates" box (`menstruates`, section 10), with a diagnosis status. Nothing else gates it: not age, pronoun or behavior. A pronoun rule was tried first and replaced on 2026-12-08, because "they" can be a boy and a trans boy using "he" got no row | primary care |
| `diet` | manage | a diagnosis status, and the feeding flag or a feeding disorder or ARFID in the plan (confirmed or suspected). Says "children", not "autistic children", when autism is being ruled out. Separate from `growth` so either can be left out | primary care |
| `pica` | manage | a diagnosis status and pica selected | primary care, lead repeated yearly |
| `seizures` | manage | confirmed autism with an intellectual disability or global developmental delay specifier (confirmed or suspected), and neither neurology nor an EEG in the list | primary care |
| `hearing` | manage | a diagnosis status, school age or older, language level below conversational, and no audiology referral in the list (young children with a speech concern are referred by `ruleAudiology`) | primary care |
| `tNewConcern`, `tBehavior`, `tDocs` | refer | `diagStatus` is `confirmed` | — |
| `tSleep` | refer | `S.sleep` or the sleep-disorder comorbid | — |
| `tAdhd` | refer | same test as `adhd` | — |
| `tMood` | refer | depression or anxiety in the plan: "not improving with treatment, or is worsening" comes back to DBP, not to psychiatry | — |
| `tSuicide` | other, printed first | confirmed ADHD, anxiety, depression or OCD in the plan (atomoxetine and every antidepressant carry the boxed warning). **Locked**: it cannot be left out while the `mood` row prints, because that row points to it | emergency evaluation; BSSA; local mental health options |
| `tPsych` | other | same test as `tSuicide`. "Hold any stimulant" prints only with ADHD medication; the substance-use clause says "tell child psychiatry promptly" when a psychiatry referral is already in the list | same-day evaluation; child psychiatry |
| `tRegress` | other | any `diagStatus` | neurology |
| `tCatatonia` | other | `comorbid` has `catatonia_history` | psychiatry, same day |

Sections print in this order, each under its own heading, and a group with no kept row prints nothing: **DBP follow-up** (§13.3), first because whether this clinic is still following is what a PCP looks for first; **Next steps**; **Ongoing primary care** (reads "Ongoing primary care between DBP visits" under plan `dbp`); **Please re-refer to DBP if** (reads "Please contact us before the return visit if" while a return is still expected, `pcpReturnExpected()`); **Urgent concerns and other services**. The title is "RECOMMENDATIONS FOR PRIMARY CARE from Developmental-Behavioral Pediatrics (DBP)".

This order and wording came from the council on the tool's text outputs (2026-11-13; five reviewers, three rounds, 70 to 76% agreement on the option adopted) and the attending's answers the same day. Nothing was dropped or merged: the reviewing general pediatrician's point was that a PCP acts on about five lines and reads the rest once, so order matters more than length. The two rechecks that carry a clock (`sleepRecheck`, `mood`) are actions for that reason.

Both the therapy row and the referral row say that this clinic placed every referral and that some insurance plans need one re-sent from primary care (attending, 2026-11-13); the sentence prints once, on the referral row when there is one.

The suicide triage is stated once, in `tSuicide`, and the `mood` row points to it by heading name, never by position ("below"), because the order of sections can change. `d.lock` on a row is the test for "cannot be left out"; `pcpBuild()` ignores a saved `pcpOmit` entry for a locked row and the tab disables its button.

The `other` group exists because the best-supported triggers do not belong to DBP. Loss of skills goes to neurology and possible catatonia to psychiatry in every source found, and the attending confirmed that routing on 2026-11-12. Sending them back to this clinic first would only add a delay.

### 13.3 Follow-up lines: a standing line that selections override

The **DBP follow-up** lines always print and cannot be left out: the list must say whether this clinic expects the child back. The design is a mix on purpose.

- **Standing.** With plan `pcp`, no typed return interval, and nothing left with this clinic, the line is "We have not scheduled routine DBP follow-up and are returning the child's routine care to you with the recommendations below. This is not a discharge: the child remains a patient of our clinic, and we would be glad to see the child and family again ...", followed by how to return. An earlier council's parent reviewer read "needed" as "your child no longer needs us", and "no routine follow-up" is not a discharge (attending, 2026-11-13), so "This is not a discharge" stays in so many words (council, 2026-12-07). From adolescence the clause reads "the patient remains in our care".
- **Overridden per selection.** `pcpCtx().open` lists what the form says only this clinic can finish. Any entry, or a typed return interval, replaces the standing line with "We plan one more visit [in the typed interval] to [the open items], after which we expect to return the child's routine care to you." With an interval but no open item the purpose is a `{purpose of the return visit}` stop.
- **Unfinished diagnostic evaluation.** While `diagStatus` is `suspected` or `ruleOut` (`pcpCtx().evalOpen`) the line is "We will see the child again in [interval] to complete the autism diagnostic evaluation and will send our recommendations with that visit's note." This clinic keeps the child until the evaluation is done (attending, 2026-11-13), so nothing is promised about follow-up before a diagnosis exists, and the route-back line is not printed.
- **Per condition.** What needs no DBP follow-up is said once per condition, by the `manage` rows under their heading, not by repeating the standing line for each diagnosis.
- **Not discussed with the family.** The plan is normally discussed at the visit. Only the exception is recorded (attending, 2026-11-13): with `pcpNotDiscussed` ticked, plan `pcp` adds "This follow-up plan was not discussed with the family at the visit: {how and when the family will be told}." Nothing prints by default, because a "discussed" sentence printed for every patient would be an attestation nobody made.

A purely per-condition line was rejected because it fails silently: a condition the table does not know gets no statement either way. A purely standing line was rejected because it fails dangerously: it would print "no routine follow-up" for a child whose evaluation is unfinished. The mix makes the standing line the default the clinician chose, and makes every selection that leaves work here an explicit exception to it.

What counts as open work (each is something the note itself leaves with DBP):

| `open` entry | Selection |
|---|---|
| complete the autism diagnostic evaluation | `diagStatus` is `suspected` or `ruleOut` |
| complete the standardized autism testing already scheduled | confirmed, `dxEvalPath` is `certainYoung` / `certainOlder`, and `evalPathSteps().pendingTesting` |
| review the rating forms requested from school | a requested teacher material not yet marked returned |
| complete the ADHD evaluation | suspected ADHD in the plan |
| review the cognitive and adaptive testing once it is completed | `cogEvalReferralPending()` (a suspected ID/GDD specifier without prior external testing, or `bifIdRisk()`) |
| review the feeding evaluation | suspected PFD or ARFID in the plan |
| recheck mood and safety | depression in the plan, only while plan is `dbp` |
| adjust the medication started or changed today until the dose is stable | `rxStartedToday` ticked and a medication block prints (`psychRx`: confirmed ADHD, anxiety, depression or OCD in the plan). The blocks say this clinic adjusts the dose until stable (`rxOwner`), so under a hand-back that titration keeps one return visit (maintainer decision, 2026-11-12). The tool cannot tell a new prescription from a stable one, hence the box |
| review the QbTest result | QbTest referred without suspected ADHD in the plan (otherwise "complete the ADHD evaluation" covers it) |

Deliberately **not** open work (attending decisions, 2026-11-12): the sleep recheck, constipation, growth checks, ADHD medication at a stable dose (a dose started or changed today is open work, above), and, under a hand-back, the mood and safety recheck. They are `manage` rows or PCP-owned actions.

With plan `dbp` the line is "DBP follow-up continues, with a return visit [interval]" plus the open items. With no plan it is a brace stop, and that state never reaches the note.

**Route back.** Whenever routine visits stop, a second line states this clinic's rule (attending, 2026-11-12): within 2 years of the last visit the family or PCP calls the clinic directly and no new referral is needed; after 2 years, or if the child was dismissed from the clinic, a new referral is required. The clinic's number is printed (`PCP_CLINIC_PHONE`, supplied by the attending on 2026-11-13); a clinic number is not PHI. The wording is "dismissed", the attending's word, and is separate from "no routine follow-up", which is not a dismissal.

**Typed interval.** `rtcVisitPlanned()` is true when the Return to Clinic box holds anything other than blank or *only* "as needed" / "PRN" (optionally "only", a period, or "p.r.n."). The match is anchored: "6 months, sooner PRN" names a 6-month visit and prints as typed. An unanchored match once rewrote such entries to "as needed" and dropped the visit from both the note and the list. The note, the list and the gait recheck share this one test. A typed value changes the wording of the output but is never saved, so a restored string comes back without it (the standing line then prints if nothing else is open).

### 13.4 Editing, and how edits survive a rebuild

The clinician can leave a generated row out and can move rows up. There is deliberately no in-tool text editing of a generated row.

- **Leave out** (`pcpOmit`): the row is removed from every copy and from the note, and stays visible, struck through, on the tab so it can be put back.
- **Move up** (`pcpFirst`): the row goes to the top of its own group. Rows moved up keep the order they were clicked in, so any order can be reached by clicking rows in the order wanted. Rows never change group.
- **Own lines** (`pcpExtra`): typed in section 10, one per line, printed after the generated actions exactly as typed.
- **Wording changes** are made in Epic after pasting.

Edits are stored as row ids, not as text. That is what lets the list rebuild on every render without losing them: when a selection changes, each surviving row still carries its own leave-out and move-up state, new rows appear in their standard place, and nothing the clinician decided is overwritten. Free reordering by drag, and editable row text, were rejected for the same reason. Edited text has no stable identity, so a rebuild would have to either discard it or freeze a list that no longer matches the selections; and typed text can carry PHI, which a selections string may never hold.

**An edit goes when its row goes.** `pcpPruneEdits()` runs at the top of `render()` and from `selPruneOrphans()`. It drops an id from `pcpOmit` / `pcpFirst` when the row is no longer produced, the same rule the form's sub-options follow, so nothing sits hidden in `S` to ride along in the next export. A left-out row cannot also be moved up. Exception: two rows depend on typed text, which a restore never brings back, so pruning them by their full test would report the edit as "not kept" after every restore. Each carries a `keep` test, the part of its `on` test that reads no typed text, and is pruned by that instead: `labs` is always kept (its only trigger is the labs box), and `gaitRecheck` is kept while the watch-only gait selection holds and DBP follow-up is not continuing.

**Selections string.** `dbpFollowUp`, `pcpNotDiscussed`, `pcpOmit` and `pcpFirst` are saved at Full (as are `psychReasons` and `rxStartedToday`, which are listed under the mental-health sensitive category); `pcpInNote` is also in a Template; `pcpExtra` is typed and never saved. Restore accepts only ids that are in `PCP_DEFS` (`selAllowed()`), so a hand-edited string cannot inject text. The tab's buttons are drawn by `render()`, so `paintFormFromState()` needs no step for them.

### 13.5 What the plan changes elsewhere in the note

Existing lines read `dbpFollowUp`, so the note cannot contradict the list. With no plan chosen every line keeps its plan-neutral wording.

| Line | With a plan chosen |
|---|---|
| `RETURN TO CLINIC` | Plan `pcp` and no return expected (`pcpReturnExpected()` false): "No routine return visit is scheduled", with a pointer to the list when it is in the note. Otherwise the typed interval or the `{interval}` stop. A typed "as needed" or "PRN" on its own prints "Return to clinic as needed." (it used to print "Return to clinic in as needed."); an interval followed by "as needed" or "PRN" prints as typed |
| Gait recheck (§7.10) | Plan `pcp`: "at the next well visit with primary care" in place of the `{primary care or this clinic}` stop |
| Depression plan | Plan `pcp`: "Mood and safety recheck in 4 to 6 weeks with primary care." in place of "Shortened return-to-clinic interval: 4 to 6 weeks." |
| Who continues ADHD, anxiety and depression medication (`rxOwner()`) | Plan `pcp`: the hand-back sentence ("primary care then continues the medication" / "once the dose is stable, primary care can continue it", with when to return). Plan `dbp` **or no plan**: "This clinic prescribes and adjusts this medication." Handing medication to primary care is a disposition, so nothing about it prints unless the clinician chose the hand-back. The OCD and sleep blocks carry no such sentence. A unit case fails if any problem block mentions primary care when the plan is not `pcp` |
| Work primary care carries under a hand-back: sleep re-evaluation, GI, confirmed PFD, confirmed ARFID (`fuPcpVisit()`) | Plan `pcp`: "Primary care reassesses at the next visit" (sleep: "in 4 to 6 weeks with primary care"). Plan `dbp`: unchanged, because a DBP visit is coming |
| Work that stays with this clinic: suspected ADHD re-evaluation, the feeding and ARFID evaluations, teacher materials, QbTest results (`fuDbpVisit()`) | Either plan: "at the DBP return visit" |

The two classes are the same split `pcpCtx().open` uses to decide what is still open with this clinic, so the list and these lines cannot name different owners (council, 2026-11-13, 90 to 94%).

**Antipsychotic section (2026-12-08).** With `antipsychoticRx` ticked the note prints a numbered `ANTIPSYCHOTIC MEDICATION` plan section after Sleep Management: an `{indication ...}` stop, `RX_FILL`, `RX_DOSE_SOURCE`, a baseline-tests stop, the monitoring schedule the list also gives, and the `rxOwner()` sentence, so nothing about primary care prints unless the plan is the hand-back. It exists because the primary care list hands monitoring over and the PCP reads that list inside this note; a code review found the list said "we will adjust the dose" with no medication record behind it.

**Medication wording (§6 problem blocks).** Changed in the same pass, on the council's recommendation (64 to 66%) and the attending's answers of 2026-11-13:

- The note records what was prescribed; it prints no drug menu and **no dose**. Each medication block prints the behavioral plan, one sentence of reasoning, the fill-ins `RX_FILL` (agent, dose and schedule; titration; planned maximum; tried before and stopped), the dose source `RX_DOSE_SOURCE` (the 2022-2023 Florida Best Practice guideline, confirmed with the attending), class-level safety lines worded so they never imply the child takes a drug, and who prescribes it (which follows the plan, see the table above). A unit case fails if any milligram figure prints in a problem block.
- Reasoning sentences that describe this clinic's practice say "this clinic" and come from the attending: guanfacine ER or clonidine ER with emotional dysregulation beyond ADHD or a sleep problem; atomoxetine when anxiety co-occurs; sertraline or fluoxetine first for anxiety and depression, early move to duloxetine for depression that is not responding; mirtazapine only after an SSRI with an alpha-2 agonist has not been enough and medical causes are ruled out; sertraline for OCD with referral to the psychiatry OCD clinic and the psychology OCD therapy clinic.
- Statements printed as done for every patient became fill-ins: `{Boxed warning discussed: yes / no}`, `{provided / not needed, screen negative}`.
- One melatonin statement (`RX_MELATONIN`) in all three places it appears, with no milligrams: the guideline's ceiling differs for children and adolescents and the tool takes no age in years.
- The four "Psychiatry co-management" lines and "Psychiatry referral: strongly recommended" are gone; psychiatry is by exception (§7.2 rule 10).
- Statistics reworded to what their sources say: sibling recurrence ("about 1 in 5"), GI symptoms ("more common", the source is an odds ratio), feeding referral (no "20 foods"), growth ("falling across percentile lines", no fixed BMI percentile).

### 13.6 Clinical content ledger

**Rewording of 2026-12-07.** The whole list was reworded as a letter from one clinician to another ("Please", "we recommend", timing-first labels, new headings). No trigger, owner, timeframe or clinical statement changed, so every status below still stands. A one-sitting council reviewed it (88 to 92%) and required seven corrections, all applied: "This is not a discharge" kept verbatim; family rows name the family in the sentence; the 60-day clause, the sleep-study clause and the neurology ending keep their conditions (unit case); step 2 of the mood row stays an instruction in its own sentence; "routine care" throughout; timeframe detail kept in the label; headings quoted exactly. New "medical causes to watch" rows were reviewed by an independent council the same day (four voices, two rounds, 60 to 76% for a selection-driven set; printing them for every child with autism was rejected by all four) and built on the attending's answers: `antipsychotic`, `painSource`, `cycle`, `diet`, `pica`, `seizures`, `hearing`. A vision row was not built: the form cannot tell a failed screen from no screen.

**Plain-language rewrite (maintainer request, 2026-11-12).** Every row and follow-up line was rewritten for the PCP reader: action first, short sentences, "we" for this clinic and "you" for primary care, and a plain reason where one helps ("so it cannot wait", "Nothing is needed from you"). No clinical fact was dropped and no number was added except the ASQ facts below. A row's text may now hold later lines (`\n`) for numbered steps or sub-points: `pcpSectionLines()` prints them as 6-space continuations that the rich note keeps inside the bullet, and `pcpLinesHtml()` indents them on the tab and in the Word copy. Two rows use this: `mood` (the ASQ as three numbered steps) and `tSuicide` (one sub-point per situation). The aim, at the maintainer's request, is that the ASQ reads as easy and doable for a clinician who is not a mental health specialist, which is who NIMH built it for.

**ASQ facts added to `mood` and `tSuicide` (added; `[nimh-asq-toolkit]`, toolkit materials page read 2026-11-12):** NIMH designed the ASQ for medical settings; it is free; 4 yes/no questions; about 20 seconds to give; the toolkit has the questions, a script (asking the parent to step out) and the BSSA worksheet; the BSSA takes about 10 to 15 minutes and is done by a trained clinician, physicians among them; every patient who screens positive gets the toolkit's Patient Resource List.

Per the clinic's working rule, each clinical statement is marked **reworded** (the note already says it), **attending** (decided by the maintainer on 2026-11-12 or 2026-11-13), or **added** (new in this feature; review before relying on it). Sources are in `docs/references.md` §11. Guideline full texts could not be opened when this was written, so "abstract" means the PubMed abstract was read and nothing more.

| Row | Status | Basis |
|---|---|---|
| `antipsychotic` | attending (2026-12-07): the PCP takes over once the dose is stable; lipids yearly. Reworded from the Florida table for the rest | `[fl-bhc-2022]` Table 2: weight and BMI quarterly after week 12; blood pressure and fasting glucose or hemoglobin A1c at baseline, week 12 and annually; extrapyramidal monitoring; prolactin signs ("gynecomastia, galactorrhea, irregular menses"). **Yearly lipids depart from that table (every 5 years) on the attending's decision and follow `[pringsheim-2011]`.** `[hyman-2020]` names the same items with no schedule. "After our baseline tests" keeps baseline with the prescriber (council general pediatrician) |
| `painSource` | added; gated by the council (2026-12-07, four independent voices) | `[hyman-2020]`, full text: "acute sources of pain, such as otitis media, dental injury, fracture"; "New onset of severe behaviors requires consideration of potential medical reasons"; `[buie-2010]`. "Disrupted sleep" from the same report's GI section |
| `cycle` | attending (2026-12-07), kept against the council's advice to drop it | `[skommer-2025]`, full text: case reports and surveys, findings "mixed", mainly with intellectual disability. Not in `[hyman-2020]`. Worded as something to consider, never as a finding |
| `diet` | added | `[hyman-2020]`: "a dietary history should be obtained at health supervision visits"; scurvy reported. Presenting signs: `[defrancesco-2025]` (full text; limp or leg pain 9 of 10), `[ma-2016]`, `[pan-2021]` (abstracts). The council removed the nutrient sentence (protein unverified) and a vitamin C instruction (unsourced) |
| `pica` | attending (2026-12-07): the PCP orders at follow-up; this clinic may order first when risk is high. Added: the yearly repeat | `[hyman-2020]`: "Laboratory monitoring of blood lead and iron deficiency in children with pica is suggested in the context of primary care". Yearly: `[hauptman-2019]`, one expert review, full text. "CBC and ferritin" is an example, not a guideline's wording |
| `seizures` | added; no figure by decision of all four council voices | `[hyman-2020]`: risk "is not increased in individuals with ASD without intellectual disability"; onset peaks in early childhood and adolescence; "consult with a pediatric neurologist when concerned about ... the possibility of seizures". The three example signs are clinic wording. `[liu-2022]` and the 7 to 23% range were considered and deliberately not printed |
| `hearing` | added (three of four council voices); attending: the clinic often orders audiology itself | `[hyman-2020]`: "Children with language delay or inattention to language should have an evaluation of their hearing as part of their initial evaluation". "Speech stalls or regresses" is clinic wording |
| `therapyStart` | added: PCP confirms at the next visit. Reworded: case manager, repeated waitlist calls (the council general pediatrician's wording). Attending: this clinic placed every referral; some need re-sending for insurance | No guideline gives an interval for confirming services started; "next visit" is a visit, not a number |
| `referrals` | added: PCP confirms. Reworded: genetics owns its own testing. Attending: re-sending | Note's Medical Referrals text |
| `earlySteps`, `schoolEval` | reworded (third-birthday deadline, 60 days) | Note; `[idea-34cfr300]` |
| `fdlrs` | reworded, with "Family" as owner added | Note |
| `gaitRecheck` | reworded | Note §7.10; `[gelfer-2024]` |
| `eeg`, `labs` | added: the ordering clinic reviews its own results | Ordinary practice; no source needed |
| `sibling` | reworded (sibling risk), added: screening at 18 and 24 months | `[lipkin-2020]`, abstract |
| `transition` | reworded; "early adolescence" in place of the note's ages | AAP transition reports, abstract (not yet in references.md because no number from them is printed) |
| `safety` | added: PCP revisits at well visits | `[hyman-2020]` abstract names wandering; water safety is this clinic's counseling topic |
| `sleepRecheck`, `sleep`, `tSleep` | reworded (4 to 6 weeks, sleep-study signs); behavioral plan then melatonin. "At the dose stated in the plan" relies on the PCP always receiving the full note (attending, 2026-11-13) | Note; `[williams-buckley-2020]`, abstract; `[fl-bhc-2022]` insomnia section. No dose printed |
| `gi` | reworded | Note ("per GI or PCP guidance") |
| `growth` | reworded; the fixed BMI percentile was removed because it misses a fall across percentile lines | Note; council 2026-11-13 |
| `adhd`, `tAdhd` | attending | `[wolraich-2019]` supports PCP management; `[barbaresi-2020]` classes ADHD with autism as complex ADHD needing specialist assessment. The two disagree and the attending chose: this clinic adjusts until stable, the PCP then prescribes and monitors, treatment failure returns to DBP. Mood or irritability in the monitoring list and the slower-titration sentence: `[rupp-2005]` (more adverse effects with autism) |
| `mood` | attending (PCP owns the recheck, using the NIMH ASQ and the BSSA after a positive screen). Added, from the council psychiatrist and parent reviewers: the wording for a younger or non-speaking child, and "a negative screen does not override caregiver or clinician concern" | `[aguinaldo-2021]`, `[horowitz-2012]` (age 10); `[nimh-asq-toolkit]` outpatient pathway and BSSA worksheet, read 2026-11-13; `[aap-mh-toolkit-2e]`. No validated screen for a younger or minimally verbal child was found, which is why that sentence asks rather than names a tool |
| `tSuicide` | attending (BSSA, the 72-hour local options, the CAT team number); reworded from the BSSA worksheet (emergency evaluation; safety plan; lethal means; 72 hours) | `[nimh-asq-toolkit]`. The local services are named as the attending gave them and were not independently checked: confirm names and the CAT number with the clinic before each release |
| `tPsych` | attending (psychiatry only for mania, psychosis, treatment failure or complicating substance use). Changed 2026-11-13: new mania or psychosis is a same-day evaluation, not a routine referral, and a stimulant is held | AAP ADHD Toolkit ("immediate mental health specialty evaluation" for psychosis), read in the clinic's copy |
| `tMood` | attending (2026-11-13): not improving comes back to DBP | Clinic policy |
| `tGdd` | added; now a PCP action at school entry | DSM-5-TR requires reassessment of a GDD diagnosis `[apa-dsm-5-tr-2022]`; read secondhand |
| `tNewConcern`, `tBehavior`, `tDocs` | attending (chosen as the standing set) | No guideline publishes return-to-DBP criteria; this is clinic policy |
| `tRegress` | attending (neurology, not DBP) | Consistent with every source found |
| `tCatatonia` | reworded | Note's catatonia-history block |
| Route back (2 years, direct call, the phone number, "not discharged") | attending | Clinic scheduling policy |
| Standing line | attending chooses it per child | No guideline says routine DBP follow-up is unnecessary, and none sets an interval. `[lipkin-2020]` places chronic condition management in the medical home; `[forrest-2000]` is why owners and the follow-up arrangement are always stated; `[baum-2024]` is why the visits matter. No study has tested hand-back to primary care for access or safety |

---

## 12. Maintenance protocol

### 12.1 When to update

Any change to the following files or constructs requires updating this doc **in the same commit**:

- `render()`, `generateNote()`, `generateClinicalSummary()`
- `_abaContent()`, `_iepLetterContent()` (or their `Plain()` siblings)
- Any `rule*()` function or its conditions, or the letter-eligibility predicates `abaLetterEligible()` / `iepLetterEligible()` (§5)
- The `OV_DEFS` array, `resolveOv()`, `referralIncluded()`, `cycleOverride()`
- `syncABATargetsFromNeeds()`, `bridgeCogProfileToSpecifier()`, `validateCriteria()`
- Adding/removing/renaming any property on `S`
- Adding/removing any HTML control that mutates a `Set` on `S`
- `getPron()`, `V3_MAP`, `v3()`, `aOr()`
- `SEC_TABLE` (adding/removing a collapsed-by-default section, or changing a `content`/`relevant` predicate), `secAutoOpenKeys()`, `setSecOpen()` — the form-section defaults and auto-open rules (§1.5). The markup classes on the section's head and body must change in the same commit (the invariants lane enforces it).
- `SEL_FIELDS` / `SEL_TYPED` / `SEL_TEMPLATE` / `SEL_SENSITIVE` / `SEL_SUBROWS` / `SEL_ROW_FIELDS` / `SEL_SUBSETS` / `SEL_MENUS` / `SEL_ID_FLAGS`, `encodeSelections()`, `decodeSelections()`, `selPruneOrphans()`, `paintFormFromState()` — export / restore selections (§1.6). The lanes enforce each step: a new `S` property must be classified (unit); a saved field must have a control restore can repaint (invariants K); a new reveal-on-check sub-row needs a `SEL_SUBROWS` predicate and a `SEL_ROW_FIELDS` entry naming the fields inside it (invariants I); any added, removed or renamed field or option must be reconciled with `tests/selections-vocabulary.json` (invariants L), and a removal or rename needs a `SEL_VERSION` bump and a migration first. Then run the browser round trip (`.claude/skills/verify/scripts/roundtrip.js`). **`SEL_TEMPLATE` and `SEL_TYPED` are also restated in plain words for clinicians in three places: the panel hint in `setSelLevel()`, README.md "Save your selections and reuse them", and `docs/branching-logic-for-clinicians.html` "Saving your selections for later".** That list is what a clinician relies on when deciding what is safe to keep, so a field added to or removed from either table must be reflected in all three in the same commit; no lane can read the prose. Example strings in the docs are checked (invariants M).
- `RX_FILL` / `RX_DOSE_SOURCE` / `RX_BOXED` / `RX_ACTIVATION` / `RX_MELATONIN`, `fuDbpVisit()`, `fuPcpVisit()` — the medication wording and plan-following follow-up lines in the note's problem blocks (§13.5). No dose may be printed: a unit case checks. `PSYCH_REASON_LABELS` / `rulePsychiatry()` — psychiatry by exception (§7.2 rule 10); the section 5 checkboxes and the label map must match (invariants lane).
- `PCP_DEFS` / `PCP_GROUPS`, `pcpCtx()`, `pcpBuild()`, `pcpFollowUpLines()`, `pcpPruneEdits()`, `rtcVisitPlanned()`, `pcpReturnExpected()` — the primary care list (§13). A row id is a saved value (`pcpOmit`, `pcpFirst`): adding one needs `npm run test:update-selections`; renaming or removing one needs a `SEL_VERSION` bump and a `SEL_MIGRATIONS` entry, exactly like a control value. A change to which selections leave work with this clinic (`pcpCtx().open`) changes when the standing "no routine DBP follow-up" line may print, so update §13.3 and the unit cases with it. New clinical wording in a row goes in the §13.6 ledger as added, reworded or the attending's.
- `PRESETS` / `MODIFIERS` / `applyPreset()` / `formHasInput()` — the archetype-preset engine (§11.17). Adding, removing, or retuning a preset, or changing how `applyPreset` drives controls, requires re-confirming the cross-preset invariant and updating §11.17.

If you're not sure whether your change qualifies, check [§1.2](#12-the-s-object--property-reference) — if your change touches anything listed there, update this doc.

### 12.2 The `// keep docs/branching-logic.md in sync` convention

Functions documented in this reference should carry a comment at their definition site:

```javascript
// keep docs/branching-logic.md §7 in sync
function ruleABA() { ... }
```

The section number is included so the reader knows which part of the doc to consult. To verify the convention is applied:

```bash
grep -n "keep docs/branching-logic.md" autism-ap-builder.html
```

This should produce one match per documented function. If a function is documented here but lacks the comment, add the comment. If a comment points to a section that no longer exists, fix the comment.

### 12.3 The "Last verified against commit" bump

The header line at the top of this file:

> **Last verified against commit:** `<sha>`

means a human has read both the doc and the code at that commit and confirmed they agree. When you update the doc as part of a code change, bump this to the new commit SHA. When you read through the doc without code changes and confirm it still matches the current state, you may also bump it.

To get the current short SHA: `git rev-parse --short HEAD`.

### 12.4 Verification procedure

A full verification pass involves:

1. **Re-read each section** with the source file open
2. **Spot-check 5 random branches** from §7's rule table — for each, navigate to the cited line and confirm the condition still matches the doc
3. **Run `grep -n "WARY:" autism-ap-builder.html`** and confirm every match is documented in §11
4. **Run `grep -n "keep docs/branching-logic.md" autism-ap-builder.html`** and confirm every function listed in §12.1 has the comment
5. **Bump the "Last verified against" SHA** to the current commit

Estimated time for a full pass: 30–45 minutes.

A "council pass" — referenced elsewhere in this doc — is a deliberation method the maintainer uses for clinical-content decisions where multiple reasonable answers exist. Several agents argue different positions before convergence. The procedure is documented in the maintainer's memory files, not in the source.

### 12.5 Reader-testing

This doc was originally validated by paste-testing into a fresh Claude with no project context. To re-test:

1. Open a new Claude conversation (Claude Code session in an unrelated directory, or claude.ai web)
2. Paste the contents of this file
3. Ask: *"If I told you that `S.criteriaB.has('b2')` becomes false, what would happen to `S.needsBehavior` and to any ABA targets?"*
4. Confirm the answer correctly references §4.4 and §9.2's rigidity exception
5. Repeat with other targeted questions

If Reader Claude struggles or contradicts itself, the relevant section needs more clarity. Reader-testing prompts are documented in the change log of this file (commit history).
