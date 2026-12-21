using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace MadeInZinjira.Security
{
    public class RunnerRequest
    {
        public string executable { get; set; }
        public string[] args { get; set; }
        public string cwd { get; set; }
        public Dictionary<string, string> env { get; set; }
        public int timeoutMs { get; set; }
        public int maxMemoryMB { get; set; }
        public int maxProcesses { get; set; }
        public bool restrictedLowIntegrity { get; set; }
        public int maxOutputBytes { get; set; }
    }

    public class RunnerResponse
    {
        public bool ok { get; set; }
        public int? exitCode { get; set; }
        public bool timedOut { get; set; }
        public string stdout { get; set; }
        public string stderr { get; set; }
        public string boundaryMode { get; set; }
        public int pid { get; set; }
        public string error { get; set; }
    }

    internal static class Native
    {
        public const uint CREATE_SUSPENDED = 0x00000004;
        public const uint CREATE_UNICODE_ENVIRONMENT = 0x00000400;
        public const uint CREATE_NO_WINDOW = 0x08000000;
        public const uint STARTF_USESTDHANDLES = 0x00000100;
        public const uint HANDLE_FLAG_INHERIT = 0x00000001;
        public const uint INFINITE = 0xFFFFFFFF;
        public const uint WAIT_OBJECT_0 = 0x00000000;
        public const uint WAIT_TIMEOUT = 0x00000102;

        public const uint TOKEN_ASSIGN_PRIMARY = 0x0001;
        public const uint TOKEN_DUPLICATE = 0x0002;
        public const uint TOKEN_QUERY = 0x0008;
        public const uint TOKEN_ADJUST_DEFAULT = 0x0080;
        public const uint TOKEN_ADJUST_SESSIONID = 0x0100;
        public const uint DISABLE_MAX_PRIVILEGE = 0x1;
        public const uint SE_GROUP_INTEGRITY = 0x00000020;
        public const int TokenIntegrityLevel = 25;

        public const int JobObjectBasicUIRestrictions = 4;
        public const int JobObjectExtendedLimitInformation = 9;
        public const uint JOB_OBJECT_LIMIT_ACTIVE_PROCESS = 0x00000008;
        public const uint JOB_OBJECT_LIMIT_JOB_MEMORY = 0x00000200;
        public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;
        // Restrict clipboard, exitwindows, global atoms, system/display settings, but keep HANDLES/DESKTOP usable for DLL init
        public const uint JOB_OBJECT_UILIMIT_SAFE = 0x00000002 | 0x00000004 | 0x00000008 | 0x00000010 | 0x00000020 | 0x00000080;

        [StructLayout(LayoutKind.Sequential)]
        public struct SECURITY_ATTRIBUTES
        {
            public int nLength;
            public IntPtr lpSecurityDescriptor;
            public bool bInheritHandle;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct STARTUPINFO
        {
            public int cb;
            public string lpReserved;
            public string lpDesktop;
            public string lpTitle;
            public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
            public short wShowWindow, cbReserved2;
            public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct PROCESS_INFORMATION
        {
            public IntPtr hProcess, hThread;
            public int dwProcessId, dwThreadId;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct SID_AND_ATTRIBUTES
        {
            public IntPtr Sid;
            public uint Attributes;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct TOKEN_MANDATORY_LABEL
        {
            public SID_AND_ATTRIBUTES Label;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct IO_COUNTERS
        {
            public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
            public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_BASIC_UI_RESTRICTIONS
        {
            public uint UIRestrictionsClass;
        }

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern IntPtr CreateJobObjectW(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool SetInformationJobObject(IntPtr hJob, int JobObjectInfoClass, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool TerminateJobObject(IntPtr hJob, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint ResumeThread(IntPtr hThread);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CreatePipe(out IntPtr hReadPipe, out IntPtr hWritePipe, ref SECURITY_ATTRIBUTES lpPipeAttributes, uint nSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool SetHandleInformation(IntPtr hObject, uint dwMask, uint dwFlags);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool ReadFile(IntPtr hFile, byte[] lpBuffer, uint nNumberOfBytesToRead, out uint lpNumberOfBytesRead, IntPtr lpOverlapped);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern IntPtr CreateFileW(string lpFileName, uint dwDesiredAccess, uint dwShareMode, ref SECURITY_ATTRIBUTES lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern bool CreateProcessW(
            string lpApplicationName,
            string lpCommandLine,
            IntPtr lpProcessAttributes,
            IntPtr lpThreadAttributes,
            bool bInheritHandles,
            uint dwCreationFlags,
            IntPtr lpEnvironment,
            string lpCurrentDirectory,
            ref STARTUPINFO lpStartupInfo,
            out PROCESS_INFORMATION lpProcessInformation);

        [DllImport("advapi32.dll", SetLastError = true)]
        public static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

        [DllImport("advapi32.dll", SetLastError = true)]
        public static extern bool CreateRestrictedToken(IntPtr ExistingTokenHandle, uint Flags, uint DisableSidCount, IntPtr SidsToDisable, uint DeletePrivilegeCount, IntPtr PrivilegesToDelete, uint RestrictedSidCount, IntPtr SidsToRestrict, out IntPtr NewTokenHandle);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern bool ConvertStringSidToSidW(string StringSid, out IntPtr ptrSid);

        [DllImport("advapi32.dll", SetLastError = true)]
        public static extern bool SetTokenInformation(IntPtr TokenHandle, int TokenInformationClass, ref TOKEN_MANDATORY_LABEL TokenInformation, int TokenInformationLength);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern bool CreateProcessAsUserW(
            IntPtr hToken,
            string lpApplicationName,
            string lpCommandLine,
            IntPtr lpProcessAttributes,
            IntPtr lpThreadAttributes,
            bool bInheritHandles,
            uint dwCreationFlags,
            IntPtr lpEnvironment,
            string lpCurrentDirectory,
            ref STARTUPINFO lpStartupInfo,
            out PROCESS_INFORMATION lpProcessInformation);
    }

    internal static class Program
    {
        private static string QuoteArg(string arg)
        {
            if (arg == null) return "\"\"";
            if (arg.Length == 0) return "\"\"";
            if (arg.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) return arg;
            var sb = new StringBuilder();
            sb.Append('"');
            int backslashes = 0;
            foreach (char c in arg)
            {
                if (c == '\\')
                {
                    backslashes++;
                }
                else if (c == '"')
                {
                    sb.Append('\\', backslashes * 2 + 1);
                    sb.Append('"');
                    backslashes = 0;
                }
                else
                {
                    if (backslashes > 0) sb.Append('\\', backslashes);
                    backslashes = 0;
                    sb.Append(c);
                }
            }
            if (backslashes > 0) sb.Append('\\', backslashes * 2);
            sb.Append('"');
            return sb.ToString();
        }

        private static string BuildCommandLine(string exe, string[] args)
        {
            var parts = new List<string> { QuoteArg(exe) };
            if (args != null)
            {
                foreach (var a in args) parts.Add(QuoteArg(a));
            }
            return string.Join(" ", parts);
        }

        private static string ResolveExecutable(string exe, string pathEnv)
        {
            if (Path.IsPathRooted(exe) || exe.Contains("\\") || exe.Contains("/"))
            {
                return exe;
            }
            string searchPath = !string.IsNullOrEmpty(pathEnv) ? pathEnv : Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] exts = new[] { "", ".exe", ".cmd", ".bat" };
            foreach (var dir in searchPath.Split(';'))
            {
                if (string.IsNullOrWhiteSpace(dir)) continue;
                foreach (var ext in exts)
                {
                    var candidate = Path.Combine(dir.Trim(), exe + ext);
                    if (File.Exists(candidate)) return candidate;
                }
            }
            return exe;
        }

        private static IntPtr BuildUnicodeEnvBlock(Dictionary<string, string> env)
        {
            var sb = new StringBuilder();
            var sorted = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (env != null)
            {
                foreach (var kv in env) sorted[kv.Key] = kv.Value ?? "";
            }
            foreach (var kv in sorted)
            {
                sb.Append(kv.Key).Append('=').Append(kv.Value).Append('\0');
            }
            sb.Append('\0');
            return Marshal.StringToHGlobalUni(sb.ToString());
        }

        private static void ReadPipeBounded(IntPtr hPipe, MemoryStream dest, int maxBytes)
        {
            byte[] buf = new byte[4096];
            uint read;
            while (Native.ReadFile(hPipe, buf, (uint)buf.Length, out read, IntPtr.Zero) && read > 0)
            {
                if (dest.Length < maxBytes)
                {
                    int toWrite = (int)Math.Min(read, maxBytes - dest.Length);
                    dest.Write(buf, 0, toWrite);
                }
            }
        }

        private static int Main()
        {
            Console.OutputEncoding = Encoding.UTF8;
            Console.InputEncoding = Encoding.UTF8;
            var serializer = new JavaScriptSerializer { MaxJsonLength = 1048576 };

            try
            {
                string line = Console.In.ReadLine();
                if (string.IsNullOrWhiteSpace(line))
                {
                    Console.WriteLine(serializer.Serialize(new RunnerResponse { ok = false, error = "Empty runner request" }));
                    return 2;
                }

                var req = serializer.Deserialize<RunnerRequest>(line);
                if (req == null || string.IsNullOrWhiteSpace(req.executable))
                {
                    Console.WriteLine(serializer.Serialize(new RunnerResponse { ok = false, error = "Missing executable" }));
                    return 2;
                }

                int maxOut = req.maxOutputBytes > 0 ? req.maxOutputBytes : 65536;
                int timeoutMs = req.timeoutMs > 0 ? req.timeoutMs : 30000;

                // 1. Create Job Object (KILL_ON_JOB_CLOSE + resource limits)
                IntPtr hJob = Native.CreateJobObjectW(IntPtr.Zero, null);
                if (hJob == IntPtr.Zero)
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateJobObjectW failed");
                }

                var extLimit = new Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                uint flags = Native.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                if (req.maxProcesses > 0)
                {
                    flags |= Native.JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
                    extLimit.BasicLimitInformation.ActiveProcessLimit = (uint)req.maxProcesses;
                }
                if (req.maxMemoryMB > 0)
                {
                    flags |= Native.JOB_OBJECT_LIMIT_JOB_MEMORY;
                    extLimit.JobMemoryLimit = (UIntPtr)((ulong)req.maxMemoryMB * 1024UL * 1024UL);
                }
                extLimit.BasicLimitInformation.LimitFlags = flags;

                int extSize = Marshal.SizeOf(extLimit);
                IntPtr pExt = Marshal.AllocHGlobal(extSize);
                try
                {
                    Marshal.StructureToPtr(extLimit, pExt, false);
                    if (!Native.SetInformationJobObject(hJob, Native.JobObjectExtendedLimitInformation, pExt, (uint)extSize))
                    {
                        throw new Win32Exception(Marshal.GetLastWin32Error(), "SetInformationJobObject(ExtendedLimit) failed");
                    }
                }
                finally
                {
                    Marshal.FreeHGlobal(pExt);
                }

                var uiLimit = new Native.JOBOBJECT_BASIC_UI_RESTRICTIONS { UIRestrictionsClass = Native.JOB_OBJECT_UILIMIT_SAFE };
                IntPtr pUi = Marshal.AllocHGlobal(Marshal.SizeOf(uiLimit));
                try
                {
                    Marshal.StructureToPtr(uiLimit, pUi, false);
                    Native.SetInformationJobObject(hJob, Native.JobObjectBasicUIRestrictions, pUi, (uint)Marshal.SizeOf(uiLimit));
                }
                finally
                {
                    Marshal.FreeHGlobal(pUi);
                }

                // 2. Setup pipes for stdout / stderr and NUL for stdin
                var sa = new Native.SECURITY_ATTRIBUTES
                {
                    nLength = Marshal.SizeOf(typeof(Native.SECURITY_ATTRIBUTES)),
                    lpSecurityDescriptor = IntPtr.Zero,
                    bInheritHandle = true
                };

                IntPtr hOutRead, hOutWrite, hErrRead, hErrWrite;
                if (!Native.CreatePipe(out hOutRead, out hOutWrite, ref sa, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
                if (!Native.CreatePipe(out hErrRead, out hErrWrite, ref sa, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
                Native.SetHandleInformation(hOutRead, Native.HANDLE_FLAG_INHERIT, 0);
                Native.SetHandleInformation(hErrRead, Native.HANDLE_FLAG_INHERIT, 0);
                IntPtr hNulIn = Native.CreateFileW("NUL", 0x80000000 /* GENERIC_READ */, 3, ref sa, 3 /* OPEN_EXISTING */, 0x80, IntPtr.Zero);

                // 3. Optional Low Integrity Restricted Token
                IntPtr hRestricted = IntPtr.Zero;
                string boundaryMode = "job-object";
                if (req.restrictedLowIntegrity)
                {
                    IntPtr hProcToken;
                    if (!Native.OpenProcessToken(Process.GetCurrentProcess().Handle,
                        Native.TOKEN_DUPLICATE | Native.TOKEN_QUERY | Native.TOKEN_ADJUST_DEFAULT | Native.TOKEN_ADJUST_SESSIONID | Native.TOKEN_ASSIGN_PRIMARY,
                        out hProcToken))
                    {
                        throw new Win32Exception(Marshal.GetLastWin32Error(), "OpenProcessToken failed");
                    }
                    try
                    {
                        if (!Native.CreateRestrictedToken(hProcToken, Native.DISABLE_MAX_PRIVILEGE, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, out hRestricted))
                        {
                            throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateRestrictedToken failed");
                        }
                        IntPtr pLowSid;
                        if (!Native.ConvertStringSidToSidW("S-1-16-4096", out pLowSid))
                        {
                            throw new Win32Exception(Marshal.GetLastWin32Error(), "ConvertStringSidToSidW failed");
                        }
                        var tml = new Native.TOKEN_MANDATORY_LABEL
                        {
                            Label = new Native.SID_AND_ATTRIBUTES { Sid = pLowSid, Attributes = Native.SE_GROUP_INTEGRITY }
                        };
                        if (!Native.SetTokenInformation(hRestricted, Native.TokenIntegrityLevel, ref tml, Marshal.SizeOf(tml)))
                        {
                            throw new Win32Exception(Marshal.GetLastWin32Error(), "SetTokenInformation(LowIL) failed");
                        }
                        boundaryMode = "restricted-low-il+job-object";
                    }
                    finally
                    {
                        Native.CloseHandle(hProcToken);
                    }
                }

                // 4. Build command line and scrubbed environment block
                string pathVal = req.env != null && req.env.ContainsKey("PATH") ? req.env["PATH"] : Environment.GetEnvironmentVariable("PATH");
                string resolvedExe = ResolveExecutable(req.executable, pathVal);
                string cmdLine = BuildCommandLine(resolvedExe, req.args);
                if (resolvedExe.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase) || resolvedExe.EndsWith(".bat", StringComparison.OrdinalIgnoreCase))
                {
                    string comspec = Environment.GetEnvironmentVariable("COMSPEC") ?? "C:\\Windows\\System32\\cmd.exe";
                    cmdLine = QuoteArg(comspec) + " /c " + cmdLine;
                    resolvedExe = comspec;
                }

                IntPtr pEnv = BuildUnicodeEnvBlock(req.env);
                var si = new Native.STARTUPINFO
                {
                    cb = Marshal.SizeOf(typeof(Native.STARTUPINFO)),
                    dwFlags = (int)Native.STARTF_USESTDHANDLES,
                    hStdInput = hNulIn,
                    hStdOutput = hOutWrite,
                    hStdError = hErrWrite
                };

                Native.PROCESS_INFORMATION pi;
                uint creationFlags = Native.CREATE_SUSPENDED | Native.CREATE_NO_WINDOW | Native.CREATE_UNICODE_ENVIRONMENT;
                bool created = req.restrictedLowIntegrity
                    ? Native.CreateProcessAsUserW(hRestricted, null, cmdLine, IntPtr.Zero, IntPtr.Zero, true, creationFlags, pEnv, req.cwd, ref si, out pi)
                    : Native.CreateProcessW(null, cmdLine, IntPtr.Zero, IntPtr.Zero, true, creationFlags, pEnv, req.cwd, ref si, out pi);

                Marshal.FreeHGlobal(pEnv);
                Native.CloseHandle(hOutWrite);
                Native.CloseHandle(hErrWrite);
                if (hNulIn != IntPtr.Zero) Native.CloseHandle(hNulIn);
                if (hRestricted != IntPtr.Zero) Native.CloseHandle(hRestricted);

                if (!created)
                {
                    int err = Marshal.GetLastWin32Error();
                    Native.CloseHandle(hOutRead);
                    Native.CloseHandle(hErrRead);
                    Native.CloseHandle(hJob);
                    Console.WriteLine(serializer.Serialize(new RunnerResponse
                    {
                        ok = false,
                        boundaryMode = boundaryMode,
                        error = "CreateProcess failed (" + err + "): " + new Win32Exception(err).Message
                    }));
                    return 1;
                }

                // 5. Assign to Job Object BEFORE ResumeThread (fail closed if assignment fails)
                if (!Native.AssignProcessToJobObject(hJob, pi.hProcess))
                {
                    int err = Marshal.GetLastWin32Error();
                    Native.TerminateProcess(pi.hProcess, 1);
                    Native.CloseHandle(pi.hThread);
                    Native.CloseHandle(pi.hProcess);
                    Native.CloseHandle(hOutRead);
                    Native.CloseHandle(hErrRead);
                    Native.CloseHandle(hJob);
                    Console.WriteLine(serializer.Serialize(new RunnerResponse
                    {
                        ok = false,
                        boundaryMode = boundaryMode,
                        error = "AssignProcessToJobObject failed (" + err + ")"
                    }));
                    return 1;
                }

                Native.ResumeThread(pi.hThread);
                Native.CloseHandle(pi.hThread);

                var outStream = new MemoryStream();
                var errStream = new MemoryStream();
                var tOut = new Thread(() => ReadPipeBounded(hOutRead, outStream, maxOut));
                var tErr = new Thread(() => ReadPipeBounded(hErrRead, errStream, maxOut));
                tOut.Start();
                tErr.Start();

                uint waitRes = Native.WaitForSingleObject(pi.hProcess, (uint)timeoutMs);
                bool timedOut = waitRes == Native.WAIT_TIMEOUT;
                if (timedOut)
                {
                    Native.TerminateJobObject(hJob, 124);
                }

                // Ensure any lingering grandchildren are terminated cleanly on completion too
                uint exitCode = 124;
                if (!timedOut)
                {
                    Native.GetExitCodeProcess(pi.hProcess, out exitCode);
                }
                Native.TerminateJobObject(hJob, exitCode);

                tOut.Join(2000);
                tErr.Join(2000);
                Native.CloseHandle(hOutRead);
                Native.CloseHandle(hErrRead);
                Native.CloseHandle(pi.hProcess);
                Native.CloseHandle(hJob);

                Console.WriteLine(serializer.Serialize(new RunnerResponse
                {
                    ok = !timedOut && exitCode == 0,
                    exitCode = (int)exitCode,
                    timedOut = timedOut,
                    stdout = Encoding.UTF8.GetString(outStream.ToArray()),
                    stderr = Encoding.UTF8.GetString(errStream.ToArray()),
                    boundaryMode = boundaryMode,
                    pid = pi.dwProcessId
                }));
                return 0;
            }
            catch (Exception ex)
            {
                Console.WriteLine(serializer.Serialize(new RunnerResponse { ok = false, error = ex.Message }));
                return 1;
            }
        }
    }
}
