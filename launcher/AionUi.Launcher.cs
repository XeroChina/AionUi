using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class Launcher
{
    private static string Quote(string value)
    {
        if (value.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return value;
        var sb = new StringBuilder();
        sb.Append('"');
        int slashes = 0;
        foreach (char c in value)
        {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') { sb.Append('\\', slashes * 2 + 1); sb.Append('"'); }
            else { sb.Append('\\', slashes); sb.Append(c); }
            slashes = 0;
        }
        sb.Append('\\', slashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    private static string BuildArguments(string[] args)
    {
        var sb = new StringBuilder();
        for (int i = 0; i < args.Length; i++)
        {
            if (i > 0) sb.Append(' ');
            sb.Append(Quote(args[i]));
        }
        return sb.ToString();
    }

    // Best-effort pre-start repair of the bundled agent catalog. Uses the Node
    // runtime already shipped in Program\resources (Node 24 exposes
    // node:sqlite) so the launcher stays dependency-free. Never blocks startup:
    // no local CLI or any failure is simply ignored; on a first run (no DB yet)
    // a background pass waits for aioncore to create it.
    private static void TryPatchAgents(string root, bool waitForDatabase)
    {
        try
        {
            string script = Path.Combine(root, "patch-portable-agents.js");
            if (!File.Exists(script)) return;

            string nodeRoot = Path.Combine(root, "Program", "resources", "bundled-aioncore",
                "win32-x64", "managed-resources", "node");
            if (!Directory.Exists(nodeRoot)) return;

            string nodeExe = null;
            foreach (string dir in Directory.GetDirectories(nodeRoot))
            {
                string candidate = Path.Combine(dir, "node.exe");
                if (File.Exists(candidate)) { nodeExe = candidate; break; }
            }
            if (nodeExe == null) return;

            var psi = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = Quote(script) + " " + Quote(root) + (waitForDatabase ? " --wait" : ""),
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            psi.EnvironmentVariables["AIONUI_PORTABLE_ROOT"] = root;
            using (Process p = Process.Start(psi))
            {
                // The --wait pass needs to outlive aioncore's database creation.
                if (p != null && !p.WaitForExit(waitForDatabase ? 75000 : 15000))
                {
                    try { p.Kill(); } catch { /* ignore */ }
                }
            }
        }
        catch
        {
            // Startup must never depend on the patch succeeding.
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        string root = Path.GetFullPath(AppContext.BaseDirectory).TrimEnd(Path.DirectorySeparatorChar);
        string marker = Path.Combine(root, "portable");

        if (!File.Exists(marker))
        {
            MessageBox.Show(
                "Missing 'portable' marker next to AionUi.exe. Restore the portable folder or run Program\\AionUi.exe directly.",
                "AionUi Portable",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
            return 2;
        }

        string program = Path.Combine(root, "Program", "AionUi.exe");
        if (!File.Exists(program))
        {
            MessageBox.Show("Cannot find Program\\AionUi.exe.", "AionUi Portable", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 3;
        }

        // Fast path: an existing Data dir is repaired before the backend reads it.
        TryPatchAgents(root, false);

        var start = new ProcessStartInfo
        {
            FileName = program,
            WorkingDirectory = Path.Combine(root, "Program"),
            UseShellExecute = false,
        };
        start.Arguments = BuildArguments(args);
        start.EnvironmentVariables["AIONUI_PORTABLE_ROOT"] = root;
        start.EnvironmentVariables["AIONUI_DISABLE_AUTO_UPDATE"] = "1";

        try
        {
            using (Process p = Process.Start(start))
            {
                // First launch: aioncore creates Data\aionui\aionui-backend.db
                // only after the app is up, so the fast path above is a no-op.
                // Repair it in the background as soon as the database appears.
                var background = new System.Threading.Thread(() => TryPatchAgents(root, true));
                background.IsBackground = true;
                background.Start();

                p.WaitForExit();
                return p.ExitCode;
            }
        }
        catch (Exception ex)
        {
            MessageBox.Show("Failed to start AionUi: " + ex.Message, "AionUi Portable", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 4;
        }
    }
}
