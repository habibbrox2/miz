---
name: windows-security-engineering
description: "Assess Windows access control and execution restrictions compatible with no Sandbox/Hyper-V enablement."
---

# Windows-native security controls

## Purpose
Assess Windows access control and execution restrictions compatible with no Sandbox/Hyper-V enablement.

## Workflow
Inspect OS and available APIs; compare restricted tokens, ACLs, Job Objects, AppContainer or alternatives; prototype only when approved; document guarantees; test on host.

## Security constraints
Do not enable Windows Sandbox, Hyper-V, Virtual Machine Platform, Windows Hypervisor Platform or change BIOS. If isolation is insufficient, keep untrusted execution disabled/restricted.

## Deliverables
Threat model, feasibility matrix, design, evidence and residual-risk register.

## Verification
Access boundary, child process, token privilege, handle, env leakage and native-tool bypass tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
