# Windows Execution Boundary (Legacy)

## Status

**Retired from the active execution path.** SpecWeft now uses host-native process execution for commands routed through the terminal approval broker. The broker does not start Windows Sandbox, Hyper-V, a VM, a restricted token, AppContainer, or a Job Object runner.

See [Host-Native Execution Mode](host-native-execution.md) for the active design and its security limitations.

## Legacy implementation

The repository may retain the previous `src/security/windows-boundary.ts` and `src/security/win-job-runner/MadeInZinjiraSandboxRunner.cs` source for reference and rollback. They are not imported by the active terminal approval broker and are not required to build or run the host-native command path.

The read-only isolation probe is diagnostic only. It does not enable Windows features, change BIOS settings, create accounts, modify ACLs, or launch the legacy runner.

## Important distinction

Host-native execution is not an OS security boundary. Child processes run with the current user's permissions. Approval checks apply only to operations routed through SpecWeft's broker; native agent tools can bypass the broker.

If strong isolation is required, use a separate standard OS account with carefully reviewed ACLs, Windows Sandbox, a VM, or another OS-enforced containment mechanism. Those options are deliberately outside the current host-native execution mode.
