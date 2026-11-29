# Phase 1: Log and Home, evidence log

Gate (spec 21): see the Phase 1 gate in the spec. Status: in progress. Entries follow `README.md`.

## PR #38: Log form rules (domain)

- Requirement or rule IDs: R-LOG-01, R-LOG-02, R-MON-5, R-REL-01 to R-REL-03, R-CTY-01, spec 7.5 text limits, spec 10.1 validation messages
- CI run: PR #38 checks (copy the numbers from the "Test evidence" summary at merge)
- Tests: 36 in `donation-form.test.ts`, run in the sandbox with a Node test-runner stand-in for Jest; Node coverage shows 100% for `donation-form.ts`
- What the tests prove: a fresh form's defaults; the occasion default following category and place without overwriting a chosen one; changing "Given to" and "Where" clears what should not carry over; choosing a country fills the currency and clears an amount typed in another currency; a valid form becomes the `donations` columns (home and overseas, trimmed text, side and line only where they apply); every validation message from spec 10.1, all reported at once; every text limit at the limit and one over; the confirmation above 1,000,000
- Manual or device checks: none; no screen yet
- Not verified, and why: ESLint with typescript-eslint cannot run in the sandbox (rules most likely to fire: `no-unnecessary-condition`, `restrict-template-expressions`, `no-confusing-void-expression`); Jest's own branch counts were not run, only Node's
- Assumptions to confirm: the line defaults to paternal and the side to mine when a relationship needs one and none was chosen; mosque and charity are free text until reference lists exist; "amount_invalid" ("Enter a valid amount") is not in the spec's message table
- Spec or docs updated: `docs/evidence/phase-1.md`
