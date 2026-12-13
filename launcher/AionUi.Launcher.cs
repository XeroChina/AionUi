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
