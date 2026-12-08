# Windows Prototype Resource Feasibility

## Status
Preliminary assessment for ALIF-HOME. Hardware and feature facts are from read-only inspection; BIOS virtualization status remains unconfirmed. This is not an authorization to enable Windows features, create accounts, change ACLs, or install software.

## Known host constraints
- Device: Dell Latitude E7270
- CPU: Intel Core i5-6300U, 2 cores / 4 threads
- RAM: 11.86 GB
- Windows: Windows 10 Pro, build 19045
- C: free space approximately 12.74 GB
- F: free space approximately 53.99 GB

## Read-only platform findings
- Windows Sandbox (Containers-DisposableClientVM): Disabled.
- Hyper-V role (Microsoft-Hyper-V-All): Disabled.
- Virtual Machine Platform: Enabled.
- Windows Hypervisor Platform: Disabled.
- Windows reports a hypervisor detected; VBS status is enabled/running.
- Device Guard SecurityServicesRunning reported {0}.
- CIM CPU virtualization properties reported false for firmware virtualization, SLAT, and VM monitor extensions. These values conflict with hypervisor-present evidence and do not independently establish BIOS settings.
- Dell DCIM WMI provider and Dell Command Configure utility were not found.
- BIOS version reported as Dell 1.32.4. Direct BIOS setting inspection is still required.

## Options assessment
| Option | Resource impact | Isolation strength / limitation | Current decision |
|---|---|---|---|
| Full Hyper-V development VM | High RAM and disk overhead | Stronger guest boundary, but host integration and virtual networking need control | Defer |
| Windows Sandbox | Moderate to high transient overhead | Disposable VM boundary; feature and hardware prerequisites unresolved | Defer pending BIOS and capability verification |
| Restricted identity + NTFS ACL + Job Object | Low overhead | Useful layered host controls, but not equivalent to a VM; ACL inheritance and native process access are critical | Candidate for a carefully scoped prototype only after ACL feasibility review |
| Task workspace + brokered promotion | Low to moderate | Workflow control only; requires OS-enforced agent inability to write protected roots | Required architecture |
| AppContainer / restricted token | Low to moderate | Potentially stronger process restrictions, but coding CLI and child-process compatibility unknown | Research and compatibility probe |

## Preliminary prototype choice
Prefer a minimal layered prototype rather than a full VM on this host, subject to proof that the agent identity cannot modify protected project roots:
1. Per-task scratch workspace on a volume with sufficient free space.
2. Dedicated non-admin execution identity or equivalent restricted token.
3. Explicit ACL design with inherited ACE analysis and verification.
4. Agent process tree in a Job Object for lifecycle/resource controls.
5. Trusted broker outside the agent context for approved file promotion.
6. Network denied at an OS-enforced boundary unless a separately approved narrow exception exists.

A Job Object is not a filesystem or network sandbox. An approval dashboard or MCP gateway is not an enforcement boundary. If host ACLs and process restrictions cannot be proven against native tools and descendants, do not run untrusted agents on the host; use a disposable VM or postpone implementation.

## Resource policy for prototype
- One agent session at a time.
- No simultaneous Planner/Reviewer/Implementer sessions.
- Conservative CPU, memory, process-count, and wall-clock caps, tuned only after measurement.
- Keep runtime artifacts on F: unless a verified reason requires otherwise; maintain a minimum free-space reserve.
- No model weights, large VM images, or redundant dependency caches on C:.
- Capture peak RAM, CPU saturation, disk growth, startup latency, and cancellation time during synthetic tests.

## Decision gates
1. Confirm BIOS Intel Virtualization Technology and VT for Direct I/O status manually; do not change either.
2. Resolve contradictory CPU/hypervisor evidence using authoritative vendor/firmware information.
3. Reassess Windows Sandbox and Hyper-V feasibility.
4. Inspect effective ACLs, including inherited Authenticated Users: Modify access already observed on the SpecWeft path. Do not assume a restricted account is isolated until effective access is proven.
5. Choose the prototype only after a documented threat review and explicit implementation approval.

## Recommendation
Do not enable Windows Sandbox or Hyper-V yet. Do not create accounts or alter ACLs yet. The likely first prototype is task workspace + broker + restricted execution identity with Job Object process lifecycle control, but it is conditional on proving protected-root write denial. If that proof fails, prefer a disposable VM or defer.
