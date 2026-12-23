// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Vhome-Assistant Setup")]
[assembly: AssemblyCompany("Virtual Home (Vhome.ge)")]
[assembly: AssemblyCopyright("Copyright (C) 2026 Virtual Home (Vhome.ge)")]
[assembly: AssemblyProduct("Vhome-Assistant")]
[assembly: AssemblyVersion(AssistantSetup.Channel.Version + ".0")]
[assembly: AssemblyFileVersion(AssistantSetup.Channel.Version + ".0")]

namespace AssistantSetup {
    internal sealed class BrowserInfo {
        public string Name;
        public string Exe;
        public string Process;
        public string ExtensionsUrl;
        public bool Supported;
        internal int RequiredProcessId;
        internal bool IsOperaAir { get { return Process == "opera" && Program.OperaName(Exe, Name) == "Opera Air"; } }
        public override string ToString() { return Name + (Supported ? "" : " (not compatible)"); }
    }

    internal static class Program {
        internal const string Version = Channel.Version;
        internal const string SetupVersion = Version;
        internal const string ExtensionName = ExtensionFiles.Prefix + Version;
        internal static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Assistant");
        internal static readonly string LegacyTarget = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Assistant", "extension");
        internal static readonly string Target = Path.Combine(Root, "extension");
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        internal static string TestBrowserName;
        internal static int TestBrowserPid;

        [STAThread]
        private static int Main(string[] args) {
            try {
                if (args.Length > 0 && args[0] == "--self-test") {
                    string report = SelfTest();
                    if (args.Length > 1) File.WriteAllText(Path.GetFullPath(args[1]), report, Encoding.UTF8);
                    Console.WriteLine(report);
                    return 0;
                }
                if (args.Length > 2 && args[0] == "--gui-smoke") {
                    GuiSmoke.Run(Path.GetFullPath(args[1]), Path.GetFullPath(args[2]));
                    return 0;
                }
                if (args.Length > 3 && args[0] == "--gui-install-test") {
                    GuiSmoke.Run(Path.GetFullPath(args[1]), Path.GetFullPath(args[2]), args[3], args.Length > 4 ? Int32.Parse(args[4]) : 0);
                    return 0;
                }
                if (args.Length == 3 && args[0] == "--test-browser-pid") {
                    TestBrowserPid = Int32.Parse(args[1]); TestBrowserName = args[2];
                    var target = DiscoverBrowsers().Single(b => b.Name == TestBrowserName);
                    if (TestBrowserPid <= 0 || !BrowserExeMatches(target, Process.GetProcessById(TestBrowserPid).MainModule.FileName))
                        throw new InvalidOperationException("The test browser PID does not match the requested executable.");
                }
                if (args.Length > 0 && args[0] == "--inspect") {
                    var data = new { version = Version, target = Target, browsers = DiscoverBrowsers().Select(b => new { b.Name, b.Exe, b.Supported }).ToArray() };
                    string report = Json.Serialize(data);
                    if (args.Length > 1) File.WriteAllText(Path.GetFullPath(args[1]), report, Encoding.UTF8);
                    Console.WriteLine(report);
                    return 0;
                }
                if (args.Length > 2 && (args[0] == "--diagnose" || args[0] == "--diagnose-page" || args[0] == "--diagnose-details")) {
                    var browser = DiscoverBrowsers().Single(b => b.Name.Equals(args[1], StringComparison.OrdinalIgnoreCase));
                    if (args.Length > 3) {
                        browser.RequiredProcessId = Int32.Parse(args[3]);
                        if (browser.RequiredProcessId <= 0 || !BrowserExeMatches(browser, Process.GetProcessById(browser.RequiredProcessId).MainModule.FileName))
                            throw new InvalidOperationException("Diagnostic browser PID does not match the selected executable.");
                    }
                    File.WriteAllText(Path.GetFullPath(args[2]), new BrowserInstaller(browser, Console.WriteLine).Diagnose(args[0] == "--diagnose-page", args[0] == "--diagnose-details"), Encoding.UTF8);
                    return 0;
                }
                if (args.Length > 1 && (args[0] == "--install" || args[0] == "--verify")) {
                    var browser = DiscoverBrowsers().SingleOrDefault(b => b.Name.Equals(args[1], StringComparison.OrdinalIgnoreCase) && b.Supported);
                    if (browser == null) throw new InvalidOperationException("Requested compatible browser was not found.");
                    var messages = new List<string>();
                    string id = "", error = "", effectiveVersion = Version;
                    try {
                        var automation = new BrowserInstaller(browser, delegate(string line) { messages.Add(line); Console.WriteLine(line); });
                        if (args[0] == "--verify") id = automation.VerifyExisting();
                        else {
                            string files = InstallFiles(messages.Add, out effectiveVersion);
                            messages.Add("Files: " + files);
                            var installed = automation.Install(effectiveVersion, files == "unchanged");
                            RegisterUpdater(browser, installed);
                            id = installed;
                            messages.Add("Registered signed updates for the verified extension");
                        }
                    } catch (Exception ex) { error = ex.GetType().Name + ": " + ex.Message; messages.Add(ex.ToString()); }
                    string report = Json.Serialize(new { success = id.Length == 32 && error.Length == 0, version = effectiveVersion, browser = browser.Name, target = Target, extensionId = id, error = error, steps = messages });
                    if (args.Length > 2) File.WriteAllText(Path.GetFullPath(args[2]), report, Encoding.UTF8);
                    Console.WriteLine(report);
                    return error.Length == 0 ? 0 : 1;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new SetupForm());
                return 0;
            } catch (Exception ex) {
                if (args.Length == 0) MessageBox.Show(ex.Message, ExtensionName + " Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
                else Console.Error.WriteLine(ex.ToString());
                return 1;
            }
        }

        internal static byte[] Payload() {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Assistant.payload.zip")) {
                if (stream == null) throw new InvalidDataException("Embedded extension is missing.");
                using (var memory = new MemoryStream()) { stream.CopyTo(memory); return memory.ToArray(); }
            }
        }

        internal static Dictionary<string, byte[]> ValidatePayload(byte[] bytes) {
            return ExtensionFiles.Validate(bytes, Version);
        }

        internal static bool Within(string path, string root) {
            return Path.GetFullPath(path).StartsWith(Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
        }

        internal static bool ExactInstallPath(string value) {
            if (String.IsNullOrWhiteSpace(value) || value.Length > 1024) return false;
            try {
                string path = new string(value.Where(c => System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) != System.Globalization.UnicodeCategory.Format).ToArray()).Trim().Trim('"');
                if (path.StartsWith("~\\", StringComparison.Ordinal) || path.StartsWith("~/", StringComparison.Ordinal))
                    path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), path.Substring(2));
                Uri uri;
                if (Uri.TryCreate(path, UriKind.Absolute, out uri) && uri.IsFile) path = uri.LocalPath;
                if (!Path.IsPathRooted(path)) return false;
                return String.Equals(Path.GetFullPath(path).TrimEnd('\\', '/'), Path.GetFullPath(Target).TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase);
            }
            catch (ArgumentException) { return false; } catch (NotSupportedException) { return false; } catch (IOException) { return false; }
        }

        internal static string InstallFiles(Action<string> report, out string effectiveVersion) {
            return UpdateHost.PrepareSetup(Root, Payload(), Version, UpdateHost.Download, report, out effectiveVersion);
        }

        internal static bool CanUpdateFiles(string existing, byte[] proposed) {
            var old = Json.Deserialize<Dictionary<string,object>>(existing);
            System.Version current;
            return old.ContainsKey("version") && old.ContainsKey("name") &&
                System.Version.TryParse(Convert.ToString(old["version"]), out current) &&
                Convert.ToString(old["name"]) == ExtensionFiles.Prefix + current &&
                current < new System.Version(Version) &&
                ExtensionFiles.Policy(existing) == ExtensionFiles.Policy(Encoding.UTF8.GetString(proposed));
        }

        internal static bool OfferBackgroundUpdate(string root) {
            try {
                var file = Path.Combine(root, "extension", "manifest.json");
                return File.Exists(file) && CanUpdateFiles(File.ReadAllText(file), ValidatePayload(Payload())["manifest.json"]);
            } catch (Exception) { return false; }
        }

        internal static void WriteHelperFile(string path, byte[] bytes) {
            if (File.Exists(path)) {
                if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidDataException("Update helper file is a link.");
                if (new FileInfo(path).Length == bytes.Length && File.ReadAllBytes(path).SequenceEqual(bytes)) return;
            }
            // Never truncate a working helper if another browser is using it.
            string stage = path + "." + Guid.NewGuid().ToString("N");
            try {
                using (var file = File.Open(stage, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    file.Write(bytes, 0, bytes.Length);
                if (File.Exists(path)) File.Replace(stage, path, null);
                else File.Move(stage, path);
            } finally {
                if (File.Exists(stage)) File.Delete(stage);
            }
        }

        internal static void RegisterUpdater(BrowserInfo browser, string id) {
            if (!Regex.IsMatch(id ?? "", @"^[a-p]{32}\z")) throw new InvalidDataException("Invalid extension ID.");
            string name = "ge.assistant.updates." + id;
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Assistant", "updates", id);
            Directory.CreateDirectory(folder);
            if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException("Invalid updater folder.");
            string exe = Path.Combine(folder, "AssistantUpdates.exe");
            string manifest = Path.Combine(folder, "host.json");
            using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("Assistant.Updates.exe")) {
                if (source == null) throw new InvalidDataException("Missing signed update helper.");
                using (var data = new MemoryStream()) {
                    source.CopyTo(data);
                    WriteHelperFile(exe, data.ToArray());
                }
            }
            WriteHelperFile(manifest, Encoding.UTF8.GetBytes(Json.Serialize(new {
                name = name, description = "Vhome-Assistant signed extension updates", path = exe,
                type = "stdio", allowed_origins = new[] { "chrome-extension://" + id + "/" }
            })));
            string vendor = browser.Process == "msedge" ? @"Microsoft\Edge" :
                browser.Process == "brave" ? @"BraveSoftware\Brave-Browser" : @"Google\Chrome";
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\" + vendor + @"\NativeMessagingHosts\" + name))
                key.SetValue("", manifest, RegistryValueKind.String);
        }

        internal static List<BrowserInfo> DiscoverBrowsers() {
            var found = new List<BrowserInfo>();
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            AddBrowser(found, "Google Chrome", "chrome.exe", "chrome://extensions/", true,
                Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"), Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe"), Path.Combine(local, "Google", "Chrome", "Application", "chrome.exe"));
            AddBrowser(found, "Microsoft Edge", "msedge.exe", "edge://extensions/", true,
                Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"), Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"));
            AddBrowser(found, "Brave", "brave.exe", "brave://extensions/", true,
                Path.Combine(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"), Path.Combine(local, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"));
            AddBrowser(found, "Opera", "opera.exe", "opera://extensions/", true,
                Path.Combine(local, "Programs", "Opera", "opera.exe"), Path.Combine(local, "Programs", "Opera", "launcher.exe"), Path.Combine(pf, "Opera", "opera.exe"), Path.Combine(pf, "Opera", "launcher.exe"), Path.Combine(pf86, "Opera", "launcher.exe"));
            AddBrowser(found, "Opera Air", "opera.exe", "opera://extensions/", true,
                Path.Combine(local, "Programs", "Opera Air", "opera.exe"), Path.Combine(local, "Programs", "Opera Air", "launcher.exe"), Path.Combine(pf, "Opera Air", "opera.exe"), Path.Combine(pf, "Opera Air", "launcher.exe"), Path.Combine(pf86, "Opera Air", "launcher.exe"));
            AddBrowser(found, "Opera GX", "opera.exe", "opera://extensions/", true,
                Path.Combine(local, "Programs", "Opera GX", "opera.exe"), Path.Combine(local, "Programs", "Opera GX", "launcher.exe"), Path.Combine(pf, "Opera GX", "launcher.exe"), Path.Combine(pf86, "Opera GX", "launcher.exe"));
            AddBrowser(found, "Firefox", "firefox.exe", "", false,
                Path.Combine(pf, "Mozilla Firefox", "firefox.exe"), Path.Combine(pf86, "Mozilla Firefox", "firefox.exe"));
            AddRegisteredBrowsers(found);
            if (TestBrowserPid > 0) foreach (var item in found.Where(b => b.Name == TestBrowserName)) item.RequiredProcessId = TestBrowserPid;
            return found;
        }
        internal static bool DefaultSelected(BrowserInfo browser) { return browser.Supported && !String.Equals(browser.Process, "msedge", StringComparison.OrdinalIgnoreCase); }
        internal static string OperaRoot(string exe) {
            string folder = Path.GetDirectoryName(Path.GetFullPath(exe));
            System.Version version;
            if (System.Version.TryParse(Path.GetFileName(folder), out version)) folder = Path.GetDirectoryName(folder);
            return folder.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        }
        internal static string OperaName(string exe, string hint) {
            string label = Regex.Replace(Path.GetFileName(OperaRoot(exe)) + " " + (hint ?? ""), @"\s+", "").ToLowerInvariant();
            if (!label.Contains("operaair") && !label.Contains("operagx") && File.Exists(exe)) {
                try {
                    var info = FileVersionInfo.GetVersionInfo(exe);
                    label += Regex.Replace((info.ProductName ?? "") + (info.FileDescription ?? ""), @"\s+", "").ToLowerInvariant();
                } catch (IOException) { } catch (UnauthorizedAccessException) { }
            }
            return label.Contains("operaair") ? "Opera Air" : label.Contains("operagx") ? "Opera GX" : "Opera";
        }
        internal static string BrowserKey(BrowserInfo item) {
            return item.Process == "opera" ? "opera|" + OperaRoot(item.Exe).ToLowerInvariant() : Path.GetFullPath(item.Exe).ToLowerInvariant();
        }
        internal static bool BrowserExeMatches(BrowserInfo item, string actual) {
            if (String.Equals(Path.GetFullPath(actual), Path.GetFullPath(item.Exe), StringComparison.OrdinalIgnoreCase)) return true;
            return item.Process == "opera" && Path.GetFileName(actual).Equals("opera.exe", StringComparison.OrdinalIgnoreCase)
                && (Path.GetFileName(item.Exe).Equals("launcher.exe", StringComparison.OrdinalIgnoreCase) || Path.GetFileName(item.Exe).Equals("opera.exe", StringComparison.OrdinalIgnoreCase))
                && String.Equals(OperaRoot(actual), OperaRoot(item.Exe), StringComparison.OrdinalIgnoreCase);
        }

        internal static string CommandExecutable(string command) {
            string value = Environment.ExpandEnvironmentVariables((command ?? "").Trim());
            if (value.StartsWith("\"", StringComparison.Ordinal)) {
                int end = value.IndexOf('"', 1);
                return end > 1 ? value.Substring(1, end - 1) : "";
            }
            int extension = value.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
            return extension >= 0 ? value.Substring(0, extension + 4) : "";
        }

        private static void AddRegisteredBrowsers(List<BrowserInfo> found) {
            foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
            foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 }) {
                try {
                    using (var root = RegistryKey.OpenBaseKey(hive, view))
                    using (var clients = root.OpenSubKey(@"SOFTWARE\Clients\StartMenuInternet", false)) {
                        if (clients == null) continue;
                        foreach (string subkey in clients.GetSubKeyNames()) {
                            using (var client = clients.OpenSubKey(subkey, false))
                            using (var command = client.OpenSubKey(@"shell\open\command", false)) {
                                if (command == null) continue;
                                string exe = CommandExecutable(Convert.ToString(command.GetValue(null)));
                                if (!File.Exists(exe)) continue;
                                string process = Path.GetFileNameWithoutExtension(exe).ToLowerInvariant();
                                string name = Convert.ToString(client.GetValue(null));
                                if (process == "launcher" && (name ?? "").IndexOf("Opera", StringComparison.OrdinalIgnoreCase) >= 0) process = "opera";
                                if (process == "iexplore") continue;
                                string url = process == "chrome" ? "chrome://extensions/" : process == "msedge" ? "edge://extensions/"
                                    : process == "brave" ? "brave://extensions/" : process == "opera" ? "opera://extensions/" : process == "vivaldi" ? "vivaldi://extensions/" : "";
                                var item = new BrowserInfo { Name = process == "opera" ? OperaName(exe, name) : String.IsNullOrWhiteSpace(name) ? subkey : name, Exe = Path.GetFullPath(exe), Process = process, ExtensionsUrl = url, Supported = url.Length > 0 };
                                var existing = found.SingleOrDefault(b => BrowserKey(b) == BrowserKey(item));
                                if (existing != null) { if (process == "opera" && item.Name != "Opera") existing.Name = item.Name; continue; }
                                if (found.Any(b => b.Name == item.Name)) item.Name = String.IsNullOrWhiteSpace(name) ? subkey : name;
                                found.Add(item);
                            }
                        }
                    }
                } catch (System.Security.SecurityException) { }
            }
        }

        private static void AddBrowser(List<BrowserInfo> result, string name, string exeName, string url, bool supported, params string[] defaults) {
            var paths = new List<string>(defaults);
            {
                foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
                foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 }) {
                    try {
                        using (var root = RegistryKey.OpenBaseKey(hive, view))
                        using (var key = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exeName, false)) {
                            string value = key == null ? "" : Convert.ToString(key.GetValue(null));
                            if (!String.IsNullOrWhiteSpace(value)) paths.Insert(0, Environment.ExpandEnvironmentVariables(value.Trim('"')));
                        }
                    } catch (System.Security.SecurityException) { }
                }
            }
            foreach (string path in paths.Where(File.Exists)) {
                string full = Path.GetFullPath(path);
                var item = new BrowserInfo { Name = name, Exe = full, Process = Path.GetFileNameWithoutExtension(exeName), ExtensionsUrl = url, Supported = supported };
                if (item.Process == "opera" && OperaName(full, "") != name) continue;
                if (result.Any(b => BrowserKey(b) == BrowserKey(item))) continue;
                result.Add(item);
                break;
            }
        }

        private static string SelfTest() {
            var checks = new List<string>();
            var files = ValidatePayload(Payload());
            var proposed = files["manifest.json"];
            var previous = Json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(proposed));
            previous["version"] = "0.0.1";
            previous["name"] = ExtensionFiles.Prefix + "0.0.1";
            if (!CanUpdateFiles(Json.Serialize(previous), proposed) || CanUpdateFiles(Encoding.UTF8.GetString(proposed), proposed))
                throw new Exception("Invalid background update version check.");
            previous["permissions"] = new[] { "storage" };
            if (CanUpdateFiles(Json.Serialize(previous), proposed)) throw new Exception("Permission change offered in background.");
            checks.Add("PASS background update only offered for older compatible files");
            SetupForm.TestFileUpdate();
            checks.Add("PASS isolated files-only update, backup, Finish, no browser installation");
            checks.Add("PASS unchanged helper with a reader, locked replacement preserved, successful replacement after unlock");
            checks.Add("PASS embedded payload: required files, manifest name/version");
            if (Within(Path.Combine(Root, "..", "other"), Root)) throw new Exception("Traversal guard failed.");
            if (!Within(Target, Root)) throw new Exception("Expected install folder was rejected.");
            checks.Add("PASS canonical application-directory boundary");
            if (!ExactInstallPath(Target) || ExactInstallPath(Target + "-other")) throw new Exception("Exact installed-source comparison failed.");
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile).TrimEnd('\\');
            if (Target.StartsWith(home + "\\", StringComparison.OrdinalIgnoreCase) && !ExactInstallPath("~\\" + Target.Substring(home.Length + 1))) throw new Exception("Abbreviated browser path was not recognized.");
            if (ExactInstallPath(new string('x', 3000)) || ExactInstallPath("Extension permissions and settings") || ExactInstallPath("C:\\bad<path>")) throw new Exception("Non-path UI text was accepted as a path.");
            checks.Add("PASS exact source-folder comparison rejects similar prefixes");
            using (var memory = new MemoryStream()) {
                using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, true))
                using (var writer = new StreamWriter(zip.CreateEntry("../outside.js").Open())) writer.Write("bad");
                bool rejected = false;
                try { ValidatePayload(memory.ToArray()); } catch (InvalidDataException) { rejected = true; }
                if (!rejected) throw new Exception("Unsafe ZIP entry was accepted.");
            }
            checks.Add("PASS unsafe/unknown archive entries rejected");
            using (var memory = new MemoryStream()) {
                using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, true)) {
                    foreach (var pair in files) {
                        byte[] data = pair.Key == "manifest.json" ? Encoding.UTF8.GetBytes("{\"version\":\"0.0.1\",\"name\":\"wrong\"}") : pair.Value;
                        using (var entry = zip.CreateEntry(pair.Key).Open()) entry.Write(data, 0, data.Length);
                    }
                }
                bool rejected = false;
                try { ValidatePayload(memory.ToArray()); } catch (InvalidDataException) { rejected = true; }
                if (!rejected) throw new Exception("Wrong manifest was accepted.");
            }
            checks.Add("PASS wrong manifest version/name rejected");
            if (CommandExecutable("\"C:\\Program Files\\Browser\\browser.exe\" --flag") != @"C:\Program Files\Browser\browser.exe"
                || CommandExecutable(@"C:\Browser\browser.exe --flag") != @"C:\Browser\browser.exe"
                || CommandExecutable("unquoted-no-executable") != "") throw new Exception("Browser command parsing failed.");
            checks.Add("PASS registered-browser command parsing: quoted/unquoted executable and invalid input");
            var browsers = DiscoverBrowsers();
            if (browsers.Select(BrowserKey).Distinct().Count() != browsers.Count) throw new Exception("Duplicate browser installations.");
            if (browsers.Any(b => b.Process == "iexplore")) throw new Exception("Internet Explorer was included.");
            checks.Add("PASS browser detection: existing executables, no duplicate paths, no registry writes");
            var air = new BrowserInfo { Process = "opera", Exe = @"C:\Browsers\Opera Air\launcher.exe" };
            var airVersion = new BrowserInfo { Process = "opera", Exe = @"C:\Browsers\Opera Air\138.0.1.2\opera.exe" };
            if (!BrowserExeMatches(air, airVersion.Exe) || BrowserKey(air) != BrowserKey(airVersion)
                || BrowserExeMatches(air, @"C:\Browsers\Opera\138.0.1.2\opera.exe")
                || BrowserExeMatches(air, @"C:\Browsers\Opera Air Other\opera.exe")
                || BrowserExeMatches(air, @"C:\Browsers\Opera Air\unrelated.exe")
                || OperaName(airVersion.Exe, "") != "Opera Air"
                || OperaName(@"C:\Browsers\Opera GX\opera.exe", "") != "Opera GX") throw new Exception("Opera install-family isolation failed.");
            checks.Add("PASS Opera launcher/versioned executable identity and deduplication; sibling browsers rejected");
            if (!BrowserInstaller.RequiresDirectoryVerification(air)
                || !BrowserInstaller.RequiresDirectoryVerification(new BrowserInfo { Name = "Microsoft Edge", Process = "msedge" })
                || !BrowserInstaller.RequiresDirectoryVerification(new BrowserInfo { Name = "Opera", Process = "opera" })
                || !BrowserInstaller.RequiresDirectoryVerification(new BrowserInfo { Name = "Google Chrome", Process = "chrome" }))
                throw new Exception("Verified directory selection was bypassed.");
            checks.Add("PASS standard Opera, Air and Chrome use verified current folder selection");
            using (var form = new SetupForm()) {
                var boxes = form.BrowserBoxes;
                int expected = boxes.Count(c => DefaultSelected((BrowserInfo)c.Tag));
                if (boxes.Any(c => c.Checked != DefaultSelected((BrowserInfo)c.Tag)) || form.InstallEnabled != (expected > 0)) throw new Exception("Default browser selection is incorrect.");
                foreach (var box in boxes) box.Checked = false;
                var supported = boxes.Where(c => c.Enabled).Take(2).ToList();
                foreach (var box in supported) box.Checked = true;
                if (form.SelectedBrowsers().Count != supported.Count) throw new Exception("Multiple browser selection failed.");
                foreach (var box in boxes) box.Checked = false;
                if (form.SelectedBrowsers().Count != 0 || form.InstallEnabled) throw new Exception("Empty selection enabled installation.");
            }
            checks.Add("PASS browser checkboxes: compatible browsers selected except Edge, no Internet Explorer, empty selection disabled");
            if (!SetupForm.AllVerified(2, 2, false) || SetupForm.AllVerified(0, 0, false) || SetupForm.AllVerified(2, 1, false) || SetupForm.AllVerified(2, 2, true)) throw new Exception("Finish accepted an empty, partial or canceled batch.");
            checks.Add("PASS partial or canceled batches are not reported as successful");
            SetupForm.TestCompletion();
            checks.Add("PASS 2/3 result names Opera, defaults to Finish and offers only the unverified browser for retry");
            checks.Add("PASS verified result defaults to Finish even when a setup tab was retained");
            const string testId = "bpnaopglihcofpmmihlncdapnmfgaepb";
            if (BrowserInstaller.DetailIdFromTexts(new[] { "ID", testId, "ID: " + testId }) != testId
                || BrowserInstaller.DetailIdFromTexts(new[] { "x" + testId, new string('q', 32) }) != ""
                || BrowserInstaller.DetailIdFromTexts(new[] { testId, new string('a', 32) }) != "") throw new Exception("Ambiguous or invalid extension ID was accepted.");
            checks.Add("PASS Opera Details ID parsing: duplicate labels deduplicated, ambiguous/invalid IDs rejected");
            if (!BrowserInstaller.KnownTabCloseWarning(new[] { "Close this window?", "You are about to close a window with 39 tabs. Are you sure?", "Close window", "Cancel", "Don't warn me again" })
                || BrowserInstaller.KnownTabCloseWarning(new[] { "Close this window?", "There is unsaved work. Close window?" })
                || BrowserInstaller.KnownTabCloseWarning(new[] { "Download in progress", "Close window", "Cancel" })) throw new Exception("Unknown browser warning was accepted.");
            checks.Add("PASS Air tab-close warning recognition rejects unsaved-work and download warnings");
            if (!BrowserInstaller.KeyboardSelfTest()) throw new Exception("Virtual-key chord validation failed.");
            checks.Add("PASS layout-independent balanced browser key chords");
            if (!BrowserInstaller.UnicodeSelfTest()) throw new Exception("URL Unicode input encoding failed.");
            checks.Add("PASS balanced Unicode text input independent of keyboard layout");
            if (BrowserInstaller.UniqueNewTab(new[] { "old-a", "old-b" }, new[] { "old-a", "new", "old-b" }) != "new"
                || BrowserInstaller.UniqueNewTab(new[] { "old" }, new[] { "old" }) != ""
                || BrowserInstaller.UniqueNewTab(new[] { "old" }, new[] { "old", "new-a", "new-b" }) != "") throw new Exception("Tab ownership ambiguity was accepted.");
            checks.Add("PASS cleanup ownership: exactly one new runtime ID required; existing/ambiguous tabs rejected");
            const string edgeId = "abcdefghijklmnopabcdefghijklmnop";
            if (BrowserInstaller.EdgeDetailsId("edge://extensions/?id=" + edgeId) != edgeId
                || BrowserInstaller.EdgeDetailsId("edge://extensions/?id=" + edgeId + "x") != ""
                || BrowserInstaller.EdgeDetailsId("https://extensions/?id=" + edgeId) != ""
                || BrowserInstaller.EdgeDetailsId("edge://extensions/?id=" + edgeId + "&id=" + edgeId) != ""
                || !BrowserInstaller.EdgeLabel("menu", "Extensions menu")
                || !BrowserInstaller.EdgeLabel("loadUnpacked", "Load unpacked")
                || !BrowserInstaller.EdgeLabel("details", "Details")
                || BrowserInstaller.EdgeLabel("details", "Remove")
                || BrowserInstaller.EdgeLabel("loadUnpacked", "Pack extension"))
                throw new Exception("Edge management control or extension ID check failed.");
            if (!BrowserInstaller.IsManagementAddress("chrome://extensions/?id=abc", "chrome://extensions/")
                || BrowserInstaller.IsManagementAddress("https://extensions/", "chrome://extensions/")
                || BrowserInstaller.IsManagementAddress("chrome://extensions.evil/", "chrome://extensions/")
                || BrowserInstaller.IsManagementAddress("chrome://extensions/other", "chrome://extensions/")) throw new Exception("Cleanup accepted a foreign page.");
            checks.Add("PASS cleanup URL guard rejects unrelated pages and lookalike hosts");
            if (BrowserInstaller.DetailIdFromTexts(new[] { "\u0418\u0434\u0435\u043d\u0442\u0438\u0444\u0438\u043a\u0430\u0442\u043e\u0440: " + testId }) != testId
                || BrowserInstaller.DetailIdFromTexts(new[] { "\u10d8\u10d3\u10d4\u10dc\u10e2\u10d8\u10e4\u10d8\u10d9\u10d0\u10e2\u10dd\u10e0\u10d8: " + testId }) != testId) throw new Exception("Localized extension-ID text was rejected.");
            checks.Add("PASS language-independent extension-ID labels");
            if (!BrowserInstaller.ChooserAddressIds(new[] { "41477", "AddressBandRoot" })
                || !BrowserInstaller.ChooserAddressIds(new[] { "41477" })
                || BrowserInstaller.ChooserAddressIds(new[] { "1152", "1001" })
                || BrowserInstaller.ChooserAddressIds(new[] { "SearchEditBox" })
                || BrowserInstaller.ChooserAddressIds(new string[0])) throw new Exception("Chooser address identity accepted an unrelated edit field.");
            checks.Add("PASS chooser address control rejects folder-name, search and unidentified edit fields");
            if (!BrowserInstaller.ChooserNameIds(new[] { "1152" })
                || !BrowserInstaller.ChooserNameIds(new[] { "EditChild", "1152", "FileNameControlHost" })
                || BrowserInstaller.ChooserNameIds(new[] { "41477", "AddressBandRoot" })
                || BrowserInstaller.ChooserNameIds(new[] { "SearchEditBox", "1152" })
                || BrowserInstaller.ChooserNameIds(new[] { "1152", "AddressBandRoot" })
                || BrowserInstaller.ChooserNameIds(new string[0])) throw new Exception("Chooser filename focus identity failed.");
            checks.Add("PASS folder-name focus accepts editable descendants but rejects search, address and unidentified controls");
            return String.Join(Environment.NewLine, checks.ToArray()) + Environment.NewLine;
        }
    }

    internal sealed class SetupForm : Form {
        private readonly FlowLayoutPanel browsers = new FlowLayoutPanel();
        internal readonly List<CheckBox> BrowserBoxes = new List<CheckBox>();
        private readonly Button install = new Button();
        private readonly Button updateFiles = new Button();
        private readonly Button close = new Button();
        private readonly TextBox log = new TextBox();
        private readonly Label status = new Label();
        private readonly ProgressBar progress = new ProgressBar();
        private readonly NotifyIcon notification = new NotifyIcon();
        private bool busy;
        private volatile bool cancelRequested;
        private readonly string updateRoot;
        internal SetupForm() : this(Program.Root) {}
        private SetupForm(string root) {
            updateRoot = root;
            Text = Program.ExtensionName + " - Setup";
            Font = new Font("Segoe UI", 10);
            ClientSize = new Size(700, 550);
            MinimumSize = new Size(650, 530);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            notification.Icon = Icon;
            notification.Text = Program.ExtensionName;
            notification.BalloonTipClicked += delegate { ShowResultWindow(); };
            notification.Click += delegate { ShowResultWindow(); };
            Disposed += delegate { notification.Dispose(); };
            var logo = new PictureBox { Image = Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom, Left = 24, Top = 14, Width = 44, Height = 44 };
            var title = new Label { Text = Program.ExtensionName, Font = new Font("Segoe UI", 16, FontStyle.Bold), Left = 80, Top = 9, Width = 590, Height = 32 };
            var credit = new Label { Text = "Virtual Home  |  Vhome.ge  |  GPL-3.0-only", Left = 82, Top = 41, Width = 550, Height = 22, ForeColor = Color.FromArgb(18,112,65) };
            Controls.AddRange(new Control[] {logo, credit});
            var browserLabel = new Label { Text = "Browsers", Left = 24, Top = 75, Width = 90 };
            browsers.SetBounds(125, 69, 548, 145); browsers.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            browsers.FlowDirection = FlowDirection.TopDown; browsers.WrapContents = false; browsers.AutoScroll = true;
            foreach (var browser in Program.DiscoverBrowsers()) {
                var box = new CheckBox { Text = browser.ToString(), AccessibleName = browser.ToString(), Tag = browser, Checked = Program.DefaultSelected(browser), Enabled = browser.Supported, Width = 520, Height = 25, Margin = new Padding(0, 0, 0, 3), AutoEllipsis = true };
                box.CheckedChanged += delegate {
                    if (!busy) {
                        close.Text = "Close"; install.Text = "Install"; install.Visible = true;
                        AcceptButton = install; status.ForeColor = ForeColor;
                        notification.Visible = false;
                    }
                    UpdateInstallState();
                };
                BrowserBoxes.Add(box); browsers.Controls.Add(box);
            }
            var folderLabel = new Label { Text = "Folder", Left = 24, Top = 232, Width = 90 };
            var folder = new TextBox { Text = Program.Target, ReadOnly = true, Left = 125, Top = 227, Width = 548, BackColor = Color.FromArgb(248, 249, 250), Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right };
            status.SetBounds(24, 258, 649, 41); status.Text = "Setup enables developer mode and signed updates. Browser windows may appear.\r\nPlease wait for the result before using the keyboard or mouse."; status.AutoEllipsis = true;
            status.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            progress.SetBounds(24, 300, 649, 5); progress.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            log.SetBounds(24, 321, 649, 151); log.Multiline = true; log.ReadOnly = true; log.AccessibleName = "Installation log"; log.ScrollBars = ScrollBars.Vertical; log.BackColor = Color.FromArgb(248, 249, 250); log.BorderStyle = BorderStyle.FixedSingle; log.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
            install.Text = "Install"; install.SetBounds(464, 495, 100, 33); install.Anchor = AnchorStyles.Bottom | AnchorStyles.Right; install.BackColor = Color.FromArgb(22, 135, 73); install.ForeColor = Color.White; install.FlatStyle = FlatStyle.Flat;
            close.Text = "Close"; close.SetBounds(574, 495, 100, 33); close.Anchor = AnchorStyles.Bottom | AnchorStyles.Right;
            install.Click += StartInstall; close.Click += delegate { if (busy) { cancelRequested = true; Write("Canceling"); } else Close(); };
            FormClosing += delegate(object sender, FormClosingEventArgs e) { if (busy) { cancelRequested = true; e.Cancel = true; } };
            updateFiles.SetBounds(24, 495, 200, 33);
            updateFiles.Anchor = AnchorStyles.Bottom | AnchorStyles.Left;
            updateFiles.Text = "Background update";
            bool offer = Program.OfferBackgroundUpdate(updateRoot);
            updateFiles.Visible = offer;
            updateFiles.Click += StartBackgroundUpdate;
            Controls.AddRange(new Control[] { title, browserLabel, browsers, folderLabel, folder, status, progress, log, install, close, updateFiles });
            if (offer) {
                status.Text = "Install updates Assistant and checks the selected browsers. Browser windows may appear.";
                log.Text = "Background update only updates files. It cannot restore a removed extension." + Environment.NewLine;
            }
            AcceptButton = install; CancelButton = close;
            if (install.Enabled) ActiveControl = install;
            UpdateInstallState();
        }
        internal bool InstallEnabled { get { return install.Enabled; } }
        internal static void TestFileUpdate() {
            string root = Path.Combine(Path.GetTempPath(), "VhomeTest-" + Guid.NewGuid().ToString("N"));
            var dir = Directory.CreateDirectory(Path.Combine(root, "extension"));
            var file = Path.Combine(dir.FullName, "manifest.json");
            var helper = Path.Combine(root, "test-helper.bin");
            byte[] first = new byte[] { 1, 2 }, second = new byte[] { 3, 4 };
            Program.WriteHelperFile(helper, first);
            using (File.Open(helper, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                Program.WriteHelperFile(helper, first);
                try { Program.WriteHelperFile(helper, second); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                if (!File.ReadAllBytes(helper).SequenceEqual(first)) throw new Exception("Locked helper was overwritten.");
            }
            Program.WriteHelperFile(helper, second);
            if (!File.ReadAllBytes(helper).SequenceEqual(second)) throw new Exception("Helper replacement failed.");
            var data = Program.Json.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(Program.ValidatePayload(Program.Payload())["manifest.json"]));
            data["version"] = "0.0.1";
            data["name"] = ExtensionFiles.Prefix + "0.0.1";
            File.WriteAllText(file, Program.Json.Serialize(data));
            using (var form = new SetupForm(root)) {
                if (form.AcceptButton != form.install || form.Controls.OfType<ComboBox>().Any())
                    throw new Exception("Setup should default to a single shared browser install.");
                var handle = form.Handle;
                form.StartBackgroundUpdate(form.updateFiles, EventArgs.Empty);
                var clock = Stopwatch.StartNew();
                while (form.busy && clock.ElapsedMilliseconds < 15000) {
                    Application.DoEvents();
                    Thread.Sleep(10);
                }
                if (form.busy || form.progress.Value != 100 || form.close.Text != "Finish" || form.AcceptButton != form.close ||
                    Program.OfferBackgroundUpdate(root) || !File.ReadAllText(file).Contains(Program.ExtensionName) ||
                    Directory.GetDirectories(Path.Combine(root, "backups")).Length != 1)
                    throw new Exception("Background update failed: " + form.status.Text);
            }
            if (Program.Within(root, Path.GetTempPath()) && Path.GetFileName(root).StartsWith("VhomeTest-")) Directory.Delete(root, true);
        }
        internal List<BrowserInfo> SelectedBrowsers() { return BrowserBoxes.Where(c => c.Checked && ((BrowserInfo)c.Tag).Supported).Select(c => (BrowserInfo)c.Tag).ToList(); }
        internal static bool AllVerified(int selected, int verified, bool canceled) { return selected > 0 && verified == selected && !canceled; }
        internal static void TestCompletion() {
            using (var form = new SetupForm()) {
                var selected = new[] { "Google Chrome", "Opera", "Opera Air" }
                    .Select(name => new BrowserInfo { Name = name, Supported = true }).ToList();
                form.BrowserBoxes.Clear();
                foreach (var browser in selected) {
                    var box = new CheckBox { Checked = true, Tag = browser };
                    form.browsers.Controls.Add(box);
                    form.BrowserBoxes.Add(box);
                }
                var confirmed = new List<BrowserInfo> { selected[0], selected[2] };
                form.DisplayResult(selected, new List<BrowserInfo>(), false, 0, false, "Check connection.");
                if (form.status.Text != "No browsers attempted. Check connection." || !form.SelectedBrowsers().SequenceEqual(selected)
                        || !form.InstallEnabled || form.install.Text != "Retry")
                    throw new Exception("Preparation error was presented as failed browser installs.");
                form.DisplayResult(selected, confirmed, false, 1, false);
                if (form.status.Text != "Setup finished: 2/3 verified. Not verified: Opera."
                    || !form.SelectedBrowsers().SequenceEqual(new[] { selected[1] })
                    || form.AcceptButton != form.close || form.close.Text != "Finish" || !form.InstallEnabled || form.install.Text != "Retry")
                    throw new Exception("Partial result did not isolate Opera.");
                form.DisplayResult(selected, selected, false, 1, false);
                if (!form.status.Text.Contains("Installation complete: 3/3") || form.AcceptButton != form.close ||
                        form.close.Text != "Finish" || form.InstallEnabled || form.progress.Value != 100)
                    throw new Exception("Finish state did not match a successful batch.");
            }
        }
        internal static string BatchSummary(int total, string[] missing, bool canceled) {
            string count = (total - missing.Length) + "/" + total + " verified";
            if (canceled) return "Setup canceled: " + count;
            return missing.Length == 0 ? "Installation complete: " + count
                : "Setup finished: " + count + ". Not verified: " + String.Join(", ", missing) + ".";
        }
        private void ShowResultWindow() {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            BringToFront();
            Activate();
            if (!busy) close.Focus();
        }
        internal void DisplayResult(List<BrowserInfo> selected, List<BrowserInfo> confirmed, bool canceled, int cleanupPending, bool show, string preparationError = null, string verifiedVersion = null) {
            var missing = selected.Except(confirmed).ToList();
            bool success = AllVerified(selected.Count, confirmed.Count, canceled);
            if (missing.Count > 0) {
                foreach (var box in BrowserBoxes) box.Checked = missing.Contains((BrowserInfo)box.Tag);
            }
            busy = false;
            progress.Style = ProgressBarStyle.Blocks;
            progress.Value = selected.Count == 0 ? 0 : 100 * confirmed.Count / selected.Count;
            close.Text = "Finish";
            close.BackColor = Color.FromArgb(22, 135, 73);
            close.ForeColor = Color.White;
            close.FlatStyle = FlatStyle.Flat;
            install.Visible = !success;
            install.Text = "Retry";
            browsers.Enabled = !success;
            UpdateInstallState();
            AcceptButton = close;
            string summary = preparationError == null ? BatchSummary(selected.Count, missing.Select(b => b.Name).ToArray(), canceled)
                : "No browsers attempted. " + preparationError;
            if (confirmed.Count > 0 && verifiedVersion != null && verifiedVersion != Program.Version)
                summary = "Assistant " + verifiedVersion + ": " + summary;
            status.ForeColor = success ? Color.FromArgb(18, 112, 65) : Color.FromArgb(150, 60, 0);
            Write(summary);
            if (cleanupPending != 0) log.AppendText("Some setup tabs were left open for safety." + Environment.NewLine);
            if (!show) return;
            ShowResultWindow();
            try {
                notification.Visible = true;
                notification.ShowBalloonTip(5000, ExtensionFiles.Prefix + (verifiedVersion ?? Program.Version), summary, success ? ToolTipIcon.Info : ToolTipIcon.Warning);
            } catch (System.ComponentModel.Win32Exception) { /* The visible result remains available without a tray. */ }
        }
        private void UpdateInstallState() {
            install.Enabled = !busy && browsers.Enabled && SelectedBrowsers().Count > 0;
            install.BackColor = install.Enabled ? Color.FromArgb(22, 135, 73) : Color.FromArgb(224, 228, 232);
            install.ForeColor = install.Enabled ? Color.White : Color.FromArgb(100, 105, 110);
        }
        private void Write(string message) {
            if (InvokeRequired) { Invoke(new Action<string>(Write), message); return; }
            status.Text = message;
            log.AppendText(DateTime.Now.ToString("HH:mm:ss") + "  " + message + Environment.NewLine);
        }
        private bool RetryBrowserFocus(string name) {
            return (bool)Invoke(new Func<bool>(delegate {
                ShowResultWindow();
                var choice = MessageBox.Show(this, "Windows could not activate " + name +
                    ". Close any open dialog in that browser, then choose Retry. Cancel skips this browser.",
                    "Switch to " + name, MessageBoxButtons.RetryCancel, MessageBoxIcon.Information);
                WindowState = FormWindowState.Minimized;
                return choice == DialogResult.Retry;
            }));
        }
        private bool ConfirmAirRestart() {
            return (bool)Invoke(new Func<bool>(delegate {
                ShowResultWindow();
                return MessageBox.Show(this, "Opera Air is not exposing its extension controls. Save any unfinished work before continuing.\r\n\r\nRestart Opera Air to continue installation? Existing tabs will be requested for restoration, but unsaved form input is not guaranteed to survive. No browser will be force-closed.", "Restart Opera Air", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
            }));
        }
        // Files only: no profile automation, permission changes or helper registration.
        private void StartBackgroundUpdate(object sender, EventArgs args) {
            if (busy) return;
            busy = true;
            browsers.Enabled = updateFiles.Enabled = close.Enabled = false;
            UpdateInstallState();
            progress.Style = ProgressBarStyle.Marquee;
            Write("Updating shared extension files");
            WindowState = FormWindowState.Minimized;
            var thread = new Thread(delegate() {
                string error = null;
                try {
                    ExtensionFiles.Install(updateRoot, Program.Payload(), Program.Version, true);
                } catch (Exception ex) { error = ex.Message; }
                Invoke(new Action(delegate {
                    busy = false;
                    bool success = error == null;
                    progress.Style = ProgressBarStyle.Blocks;
                    progress.Value = success ? 100 : 0;
                    browsers.Enabled = install.Visible = !success;
                    updateFiles.Visible = false;
                    close.Enabled = true;
                    close.Text = "Finish";
                    AcceptButton = close;
                    UpdateInstallState();
                    Write(success ? "Files updated to " + Program.Version + ". Existing browsers load them at their next update check or restart."
                        : "Background update failed: " + error);
                    if (updateRoot == Program.Root) ShowResultWindow();
                }));
            });
            thread.IsBackground = true;
            thread.Start();
        }
        private void StartInstall(object sender, EventArgs args) {
            if (busy) return;
            var selected = SelectedBrowsers();
            if (selected.Count == 0) { Write("No browsers selected"); return; }
            updateFiles.Visible = false;
            busy = true; cancelRequested = false; UpdateInstallState(); close.Text = "Cancel"; browsers.Enabled = false; progress.Style = ProgressBarStyle.Marquee;
            AcceptButton = null;
            status.ForeColor = ForeColor;
            close.BackColor = SystemColors.Control; close.ForeColor = ForeColor;
            notification.Visible = false;
            WindowState = FormWindowState.Minimized;
            var started = DateTime.UtcNow;
            var worker = new Thread(delegate() {
                string logPath = "";
                var results = new List<object>();
                var confirmed = new List<BrowserInfo>();
                int cleanupPending = 0;
                string effectiveVersion = Program.Version, preparationError = null;
                bool prepared = false;
                try {
                    Write("Preparing extension files");
                    string backup = Program.InstallFiles(Write, out effectiveVersion);
                    prepared = true;
                    if (!String.IsNullOrEmpty(backup) && backup != "unchanged") Write("Previous files backed up: " + backup);
                    foreach (var browser in selected) {
                        if (cancelRequested) throw new OperationCanceledException();
                        var automation = new BrowserInstaller(browser, line => Write(browser.Name + ": " + line), delegate { return cancelRequested; }, ConfirmAirRestart, RetryBrowserFocus);
                        try {
                            Write(browser.Name + ": installing");
                            Write(browser.Name + ": browser executable: " + browser.Exe);
                            string id = automation.Install(effectiveVersion, backup == "unchanged");
                            Program.RegisterUpdater(browser, id);
                            Write(browser.Name + ": signed update helper registered");
                            results.Add(new { browser = browser.Name, success = true, extensionId = id, error = "", developerModeInitially = automation.InitialDeveloperMode, openedTabs = automation.OpenedTabs, closedTabs = automation.ClosedTabs, cleanupWarnings = automation.CleanupWarnings.ToArray() });
                            confirmed.Add(browser);
                            if (automation.CleanupWarnings.Count > 0) cleanupPending++;
                            Write(browser.Name + ": verified " + effectiveVersion);
                        } catch (OperationCanceledException) { throw; }
                        catch (Exception ex) {
                            string error = ex.GetType().Name + ": " + ex.Message;
                            results.Add(new { browser = browser.Name, success = false, extensionId = "", error = error, developerModeInitially = automation.InitialDeveloperMode, openedTabs = automation.OpenedTabs, closedTabs = automation.ClosedTabs, cleanupWarnings = automation.CleanupWarnings.ToArray() });
                            Write(browser.Name + ": not installed / not verified: " + error);
                            Write("Diagnostic: " + ex.ToString());
                        }
                    }
                } catch (OperationCanceledException) { Write("Canceled. Prepared files were retained; nothing was removed."); }
                catch (Exception ex) {
                    if (!prepared) preparationError = ex.Message;
                    Write("Setup stopped: " + ex.Message);
                }
                finally {
                    Invoke(new Action(delegate {
                        DisplayResult(selected, confirmed, cancelRequested, cleanupPending, true, preparationError, effectiveVersion);
                        try {
                            if (logPath.Length == 0 && Directory.Exists(Program.Root)) {
                                string logs = Path.Combine(Program.Root, "logs");
                                if (!Directory.Exists(logs) || (File.GetAttributes(logs) & FileAttributes.ReparsePoint) == 0) {
                                    Directory.CreateDirectory(logs);
                                    logPath = Path.Combine(logs, "setup-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss") + ".txt");
                                    File.WriteAllText(Path.Combine(logs, "setup-last-result.json"), Program.Json.Serialize(new {
                                        setupVersion = Program.SetupVersion, bundledVersion = Program.Version, extensionVersion = prepared ? effectiveVersion : null,
                                        preparationError = preparationError, reportedWindowsVersion = Environment.OSVersion.VersionString,
                                        uiCulture = System.Globalization.CultureInfo.CurrentUICulture.Name, is64BitProcess = Environment.Is64BitProcess,
                                        startedUtc = started.ToString("o"), completedUtc = DateTime.UtcNow.ToString("o"),
                                        selectedBrowsers = selected.Select(b => b.Name).ToArray(), results = results
                                    }), Encoding.UTF8);
                                }
                            }
                            if (logPath.Length > 0) File.WriteAllText(logPath, log.Text, Encoding.UTF8);
                        } catch (IOException) { } catch (UnauthorizedAccessException) { }
                    }));
                }
            });
            worker.IsBackground = true; worker.SetApartmentState(ApartmentState.STA); worker.Start();
        }
    }

    internal static class GuiSmoke {
        [StructLayout(LayoutKind.Sequential)] private struct Rectangle { internal int left, top, right, bottom; }
        [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rectangle rectangle);
        [DllImport("user32.dll")] private static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindow callback, IntPtr extra);
        private delegate bool EnumWindow(IntPtr window, IntPtr extra);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
        private static List<AutomationElement> Boxes(AutomationElement root) {
            return root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.CheckBox)).Cast<AutomationElement>().ToList();
        }
        private static bool Checked(AutomationElement box) {
            object pattern;
            if (!box.TryGetCurrentPattern(TogglePattern.Pattern, out pattern)) throw new InvalidOperationException("Browser checkbox state is not accessible.");
            return ((TogglePattern)pattern).Current.ToggleState == ToggleState.On;
        }
        internal static void Run(string report, string screenshot, string installBrowser = null, int browserPid = 0) {
            string childArgs = browserPid > 0 ? "--test-browser-pid " + browserPid + " \"" + installBrowser + "\"" : "";
            var child = Process.Start(new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, childArgs) { UseShellExecute = false });
            bool installEnabled = false;
            string title = "";
            try {
                var clock = Stopwatch.StartNew();
                while (child.MainWindowHandle == IntPtr.Zero && !child.HasExited && clock.ElapsedMilliseconds < 10000) { Thread.Sleep(100); child.Refresh(); }
                if (child.HasExited || child.MainWindowHandle == IntPtr.Zero) throw new InvalidOperationException("Setup window did not open.");
                var root = AutomationElement.FromHandle(child.MainWindowHandle);
                title = root.Current.Name;
                var install = root.FindFirst(TreeScope.Descendants, new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button), new PropertyCondition(AutomationElement.NameProperty, "Install")));
                var boxes = Boxes(root);
                if (install == null || boxes.Count == 0) throw new InvalidOperationException("Setup controls are missing.");
                if (root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ComboBox)) != null)
                    throw new InvalidOperationException("Unexpected version selector.");
                installEnabled = install.Current.IsEnabled;
                var initial = boxes.Select(b => new { browser = b.Current.Name, enabled = b.Current.IsEnabled, isChecked = Checked(b) }).ToArray();
                var detected = Program.DiscoverBrowsers();
                if (initial.Any(b => b.isChecked != Program.DefaultSelected(detected.Single(d => d.ToString() == b.browser))) || installEnabled != initial.Any(b => b.isChecked)) throw new InvalidOperationException("Default browser selection is incorrect.");
                if (initial.Any(b => b.browser.Contains("Internet Explorer") || b.browser == "Keep setup in background")) throw new InvalidOperationException("Removed controls are still present.");
                object batch = null;
                bool succeeded = true;
                bool restartPromptConfirmed = false;
                if (installBrowser != null) {
                    var requested = installBrowser == "__defaults__" ? initial.Where(b => b.isChecked).Select(b => b.browser).ToArray() : new[] { installBrowser };
                    foreach (var box in boxes) {
                        bool desired = requested.Contains(box.Current.Name) && box.Current.IsEnabled;
                        if (Checked(box) != desired) ((TogglePattern)box.GetCurrentPattern(TogglePattern.Pattern)).Toggle();
                    }
                    var ready = Stopwatch.StartNew();
                    while (!install.Current.IsEnabled && ready.ElapsedMilliseconds < 3000) Thread.Sleep(100);
                    if (!install.Current.IsEnabled || !Boxes(root).Where(Checked).Select(b => b.Current.Name).SequenceEqual(requested)) throw new InvalidOperationException("Requested browser selection was not retained.");
                    string resultPath = Path.Combine(Program.Root, "logs", "setup-last-result.json");
                    DateTime before = File.Exists(resultPath) ? File.GetLastWriteTimeUtc(resultPath) : DateTime.MinValue;
                    BrowserInstaller.ActivateInstallForGuiTest(install, child.MainWindowHandle, child.Id);
                    var timeout = Stopwatch.StartNew();
                    Dictionary<string, object> result = null;
                    while (timeout.ElapsedMilliseconds < 90000) {
                        Thread.Sleep(200);
                        if (!restartPromptConfirmed && requested.Contains("Opera Air")) {
                            // This mode is explicitly invoked for an approved live test.
                            // Only this newly created setup's exact own prompt is accepted.
                            EnumWindows(delegate(IntPtr window, IntPtr extra) {
                                uint pid; GetWindowThreadProcessId(window, out pid);
                                if (pid != child.Id) return true;
                                var dialog = AutomationElement.FromHandle(window);
                                if (dialog.Current.Name != "Restart Opera Air") return true;
                                var yes = dialog.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, "6"));
                                if (yes == null) throw new InvalidOperationException("Setup restart confirmation has no verified Yes control.");
                                ((InvokePattern)yes.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
                                restartPromptConfirmed = true;
                                return false;
                            }, IntPtr.Zero);
                        }
                        if (!File.Exists(resultPath) || File.GetLastWriteTimeUtc(resultPath) <= before) continue;
                        try { result = Program.Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(resultPath)); break; }
                        catch (IOException) { } catch (ArgumentException) { }
                    }
                    if (result == null) throw new InvalidOperationException("GUI installation did not finish within the test timeout.");
                    batch = result;
                    var selected = ((System.Collections.IEnumerable)result["selectedBrowsers"]).Cast<object>().Select(Convert.ToString).ToArray();
                    var outcomes = ((System.Collections.IEnumerable)result["results"]).Cast<Dictionary<string, object>>().ToArray();
                    succeeded = selected.SequenceEqual(requested) && outcomes.Length == requested.Length && outcomes.All(o => Convert.ToBoolean(o["success"]));
                    if (succeeded) {
                        AutomationElement finished = null;
                        var finishWait = Stopwatch.StartNew();
                        while (finished == null && finishWait.ElapsedMilliseconds < 3000) {
                            finished = root.FindFirst(TreeScope.Descendants, new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button), new PropertyCondition(AutomationElement.NameProperty, "Finish")));
                            if (finished == null) Thread.Sleep(100);
                        }
                        if (finished == null || !finished.Current.IsEnabled) throw new InvalidOperationException("Verified installation did not show Finish.");
                    }
                }
                Rectangle rect;
                if (!GetWindowRect(child.MainWindowHandle, out rect)) throw new InvalidOperationException("Setup bounds are unavailable.");
                using (var bitmap = new Bitmap(rect.right - rect.left, rect.bottom - rect.top))
                using (var graphics = Graphics.FromImage(bitmap)) {
                    IntPtr dc = graphics.GetHdc();
                    bool captured;
                    try { captured = PrintWindow(child.MainWindowHandle, dc, 2); } finally { graphics.ReleaseHdc(dc); }
                    if (!captured) throw new InvalidOperationException("Setup capture failed.");
                    bitmap.Save(screenshot, System.Drawing.Imaging.ImageFormat.Png);
                }
                File.WriteAllText(report, Program.Json.Serialize(new { success = succeeded, setupVersion = Program.SetupVersion, title = title, initialBrowsers = initial, installInitiallyEnabled = installEnabled, requestedBrowser = installBrowser, restartPromptConfirmed = restartPromptConfirmed, result = batch, screenshot = screenshot }), Encoding.UTF8);
                if (!succeeded) throw new InvalidOperationException("GUI installation reported an unverified browser. See the test result.");
            } finally {
                if (!child.HasExited) { child.CloseMainWindow(); if (!child.WaitForExit(5000)) throw new InvalidOperationException("Test setup window did not close."); }
                child.Dispose();
            }
        }
    }

    internal sealed class ExtensionCard {
        internal string Name, Version, Id;
        internal AutomationElement Toggle, Details;
    }

    internal sealed class BrowserInstaller {
        private sealed class TabLease { internal IntPtr Window; internal string Key; }
        private readonly BrowserInfo browser;
        private readonly Action<string> report;
        private IntPtr handle;
        private AutomationElement root;
        private readonly List<object> accessibilityProbes = new List<object>();
        private readonly Func<bool> canceled;
        private readonly Func<bool> confirmAirRestart;
        private readonly Func<string, bool> retryFocus;
        private sealed class FocusFailure : Exception {
            internal FocusFailure(string message) : base(message) { }
        }
        private readonly List<TabLease> ownedTabs = new List<TabLease>();
        private readonly List<string> bootstrapFiles = new List<string>();
        internal readonly List<string> CleanupWarnings = new List<string>();
        internal bool? InitialDeveloperMode;
        internal int OpenedTabs { get { return ownedTabs.Count; } }
        internal int ClosedTabs;
        private bool cleaningUp;
        private IntPtr ownedChooserWindow;
        private bool chooserOpenedHere;
        internal BrowserInstaller(BrowserInfo value, Action<string> write, Func<bool> cancel = null, Func<bool> restartConsent = null, Func<string, bool> focusConsent = null) {
            browser = value; report = write; canceled = cancel ?? delegate { return false; };
            confirmAirRestart = restartConsent; retryFocus = focusConsent;
        }
        private void CheckCanceled() {
            if (cleaningUp || !canceled()) return;
            var dialog = FolderDialog();
            if (dialog != null && ById(dialog, "1152") != null) {
                object pattern;
                var cancel = ById(dialog, "2");
                if (cancel != null && cancel.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)) ((InvokePattern)pattern).Invoke();
            }
            throw new OperationCanceledException();
        }
        private const int GW_OWNER = 4;
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindow callback, IntPtr extra);
        private delegate bool EnumWindow(IntPtr window, IntPtr extra);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, int command);
        [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr window);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumWindow callback, IntPtr extra);
        [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out UIntPtr result);
        [DllImport("oleacc.dll")] private static extern int AccessibleObjectFromWindow(IntPtr window, uint objectId, ref Guid interfaceId, [MarshalAs(UnmanagedType.Interface)] out Accessibility.IAccessible accessible);
        [DllImport("user32.dll")] private static extern int GetClassName(IntPtr window, StringBuilder name, int length);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder title, int length);
        [StructLayout(LayoutKind.Sequential)] private struct MouseInput { internal int x, y; internal uint data, flags, time; internal UIntPtr extra; }
        [StructLayout(LayoutKind.Sequential)] private struct KeyInput { internal ushort key, scan; internal uint flags, time; internal UIntPtr extra; }
        [StructLayout(LayoutKind.Explicit)] private struct InputData { [FieldOffset(0)] internal MouseInput mouse; [FieldOffset(0)] internal KeyInput keyboard; }
        [StructLayout(LayoutKind.Sequential)] private struct NativeInput { internal uint type; internal InputData data; }
        [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, NativeInput[] input, int size);

        private void TypeExactPath(AutomationElement dialog, AutomationElement input) {
            CheckCanceled();
            var current = Wait(() => ById(dialog, "1152"), value => value != null && value.Current.IsEnabled, 3000, "Folder field is unavailable.");
            object pattern;
            if (!current.TryGetCurrentPattern(ValuePattern.Pattern, out pattern) || ((ValuePattern)pattern).Current.IsReadOnly)
                throw new InvalidOperationException("Folder field cannot be assigned safely.");
            current.SetFocus();
            // Replace the complete value directly. No Ctrl+A, keyboard layout,
            // foreground window or clipboard state participates in path entry.
            ((ValuePattern)pattern).SetValue(Program.Target);
            Wait(() => { var field = ById(dialog, "1152"); object value; return field != null && field.TryGetCurrentPattern(ValuePattern.Pattern, out value) ? ((ValuePattern)value).Current.Value : ""; },
                value => value == Program.Target, 2500, "Folder field did not retain the exact expected path.");
            // Common Item Dialog commits its filename model on focus loss. An
            // Invoke action alone can otherwise submit the previously cached folder.
            var confirm = ById(dialog, "1");
            if (confirm == null) throw new InvalidOperationException("Folder confirmation button is unavailable.");
            confirm.SetFocus();
            Thread.Sleep(200);
            var committed = ById(dialog, "1152");
            object committedValue;
            if (committed == null || !committed.TryGetCurrentPattern(ValuePattern.Pattern, out committedValue)
                || ((ValuePattern)committedValue).Current.Value != Program.Target)
                throw new InvalidOperationException("Folder path changed before confirmation. Nothing was submitted.");
            report("Folder field replaced and exact path verified");
        }

        private static NativeInput[] Chord(string keys) {
            ushort[] codes;
            if (keys == "^t") codes = new ushort[] { 0x11, 0x54 };
            else if (keys == "^l") codes = new ushort[] { 0x11, 0x4C };
            else if (keys == "^a") codes = new ushort[] { 0x11, 0x41 };
            else if (keys == "^w") codes = new ushort[] { 0x11, 0x57 };
            else if (keys == "{ENTER}") codes = new ushort[] { 0x0D };
            else if (keys == "{BACKSPACE}") codes = new ushort[] { 0x08 };
            else if (keys == "%{LEFT}") codes = new ushort[] { 0x12, 0x25 };
            else throw new ArgumentException("Unapproved browser keyboard command.");
            var events = new List<NativeInput>();
            foreach (ushort key in codes) events.Add(new NativeInput { type = 1, data = new InputData { keyboard = new KeyInput { key = key, flags = key == 0x25 ? 1u : 0u } } });
            foreach (ushort key in codes.Reverse()) events.Add(new NativeInput { type = 1, data = new InputData { keyboard = new KeyInput { key = key, flags = key == 0x25 ? 3u : 2u } } });
            return events.ToArray();
        }

        internal static bool KeyboardSelfTest() {
            foreach (string keys in new[] { "^t", "^l", "^a", "^w", "{ENTER}", "{BACKSPACE}", "%{LEFT}" }) {
                var events = Chord(keys);
                int half = events.Length / 2;
                for (int i = 0; i < half; i++) {
                    if ((events[i].data.keyboard.flags & 2) != 0 || (events[events.Length - i - 1].data.keyboard.flags & 2) == 0
                        || events[i].data.keyboard.key != events[events.Length - i - 1].data.keyboard.key || events[i].data.keyboard.scan != 0) return false;
                }
            }
            try { Chord("^p"); return false; } catch (ArgumentException) { return true; }
        }
        internal static bool UnicodeSelfTest() {
            foreach (string text in new[] { "chrome://extensions/", "C:\\Users\\\u10d0\u10dc\u10d0\\Assistant", "" }) {
                var input = UnicodeInput(text);
                if (input.Length != text.Length * 2) return false;
                for (int i = 0; i < text.Length; i++) if (input[i * 2].data.keyboard.key != 0 || input[i * 2].data.keyboard.scan != text[i]
                    || input[i * 2].data.keyboard.flags != 4 || input[i * 2 + 1].data.keyboard.scan != text[i] || input[i * 2 + 1].data.keyboard.flags != 6) return false;
            }
            return true;
        }
        internal static void ActivateInstallForGuiTest(AutomationElement install, IntPtr window, int processId) {
            uint actualPid; GetWindowThreadProcessId(window, out actualPid);
            if (actualPid != processId || install.Current.ProcessId != processId || install.Current.Name != "Install")
                throw new InvalidOperationException("The test Install control is not owned by the new setup window.");
            SetForegroundWindow(window);
            install.SetFocus();
            var ready = Stopwatch.StartNew();
            while (GetForegroundWindow() != window && ready.ElapsedMilliseconds < 2000) Thread.Sleep(100);
            var focused = AutomationElement.FocusedElement;
            if (GetForegroundWindow() != window || focused == null || !Automation.Compare(focused, install))
                throw new InvalidOperationException("Setup did not receive focus. No test input was sent.");
            var input = Chord("{ENTER}");
            if (SendInput((uint)input.Length, input, Marshal.SizeOf(typeof(NativeInput))) != input.Length) {
                var releases = input.Where(e => (e.data.keyboard.flags & 2) != 0).ToArray();
                SendInput((uint)releases.Length, releases, Marshal.SizeOf(typeof(NativeInput)));
                throw new InvalidOperationException("The test Install key was not delivered completely.");
            }
        }

        internal string Diagnose(bool openPage = false, bool showDetails = false) {
            string navigationError = "";
            if (openPage) { try { OpenExtensionsPage(); } catch (Exception ex) { navigationError = ex.Message; } }
            // Air may expose the verified renderer but no native tab strip.
            if (!openPage || navigationError.Length > 0) handle = BrowserWindow();
            if (handle == IntPtr.Zero) {
                var frames = new List<object>();
                EnumWindows(delegate(IntPtr candidate, IntPtr extra) {
                    if (IsMatchingBrowserFrame(candidate)) {
                        var title = new StringBuilder(1024); GetWindowText(candidate, title, title.Capacity);
                        frames.Add(new { handle = candidate.ToInt64(), title = title.ToString(), enabled = IsWindowEnabled(candidate), minimized = IsIconic(candidate) });
                    }
                    return true;
                }, IntPtr.Zero);
                return Program.Json.Serialize(new { browserHandle = 0, requestedPid = browser.RequiredProcessId, navigationError = navigationError, nativeFrames = frames });
            }
            if (showDetails && handle != IntPtr.Zero) {
                root = AutomationElement.FromHandle(handle);
                var card = RawCards().Single(c => c.Name == Program.ExtensionName);
                Invoke(card.Details);
                Thread.Sleep(500);
            }
            var windows = new List<object>();
            uint browserPid; GetWindowThreadProcessId(handle, out browserPid);
            EnumWindows(delegate(IntPtr candidate, IntPtr extra) {
                uint pid; GetWindowThreadProcessId(candidate, out pid);
                IntPtr owner = GetWindow(candidate, GW_OWNER);
                bool owned = owner == handle;
                for (int depth = 0; !owned && owner != IntPtr.Zero && depth < 8; depth++) { owner = GetWindow(owner, GW_OWNER); owned = owner == handle; }
                if (pid != browserPid && !owned) return true;
                var type = new StringBuilder(128); GetClassName(candidate, type, type.Capacity);
                var title = new StringBuilder(512); GetWindowText(candidate, title, title.Capacity);
                windows.Add(new { handle = candidate.ToInt64(), pid = pid, owner = GetWindow(candidate, GW_OWNER).ToInt64(), type = type.ToString(), title = title.ToString(), visible = IsWindowVisible(candidate) });
                if (owned && IsWindowVisible(candidate)) {
                    var dialog = AutomationElement.FromHandle(candidate);
                    foreach (AutomationElement control in dialog.FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition)) {
                        object value;
                        if (!String.IsNullOrEmpty(control.Current.AutomationId) || control.Current.ControlType == ControlType.Text || control.Current.ControlType == ControlType.Edit || control.Current.ControlType == ControlType.Button)
                            windows.Add(new { dialogControl = control.Current.Name, id = control.Current.AutomationId, enabled = control.Current.IsEnabled, value = control.TryGetCurrentPattern(ValuePattern.Pattern, out value) ? ((ValuePattern)value).Current.Value : "" });
                    }
                }
                return true;
            }, IntPtr.Zero);
            var controls = new List<object>();
            if (handle != IntPtr.Zero) {
                root = AutomationElement.FromHandle(handle);
                foreach (AutomationElement item in PageRoot().FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition)) {
                    string id = item.Current.AutomationId;
                    if (String.IsNullOrEmpty(id) && item.Current.ControlType != ControlType.Hyperlink && item.Current.ControlType != ControlType.Text && item.Current.ControlType != ControlType.CheckBox && item.Current.ControlType != ControlType.Button && item.Current.ControlType != ControlType.Edit) continue;
                    object pattern; bool invoke = item.TryGetCurrentPattern(InvokePattern.Pattern, out pattern);
                    bool toggle = item.TryGetCurrentPattern(TogglePattern.Pattern, out pattern);
                    string state = toggle ? ((TogglePattern)pattern).Current.ToggleState.ToString() : "";
                    controls.Add(new { id = id, name = item.Current.Name, type = item.Current.ControlType.ProgrammaticName, invoke = invoke, toggle = toggle, state = state, enabled = item.Current.IsEnabled, offscreen = item.Current.IsOffscreen });
                }
            }
            var children = root == null ? new object[0] : root.FindAll(TreeScope.Children, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>()
                .Select(c => (object)new { name = c.Current.Name, id = c.Current.AutomationId, type = c.Current.ControlType.ProgrammaticName, pid = c.Current.ProcessId, handle = c.Current.NativeWindowHandle }).ToArray();
            var nativeChildren = new List<object>();
            EnumChildWindows(handle, delegate(IntPtr child, IntPtr extra) {
                var type = new StringBuilder(128); GetClassName(child, type, type.Capacity);
                var node = AutomationElement.FromHandle(child);
                var descendants = node.FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>();
                string msaaName = "", msaaError = ""; int msaaChildren = -1;
                Accessibility.IAccessible accessible;
                var iid = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71");
                int hr = AccessibleObjectFromWindow(child, unchecked((uint)-4), ref iid, out accessible);
                if (hr >= 0 && accessible != null) {
                    try { msaaName = accessible.get_accName(0); msaaChildren = accessible.accChildCount; }
                    catch (COMException ex) { msaaError = ex.Message; }
                    finally { Marshal.ReleaseComObject(accessible); }
                }
                nativeChildren.Add(new { handle = child.ToInt64(), type = type.ToString(), visible = IsWindowVisible(child), name = node.Current.Name, msaaResult = hr, msaaName = msaaName, msaaChildren = msaaChildren, msaaError = msaaError, controls = descendants.Select(el => new { id = el.Current.AutomationId, name = el.Current.Name, type = el.Current.ControlType.ProgrammaticName, offscreen = el.Current.IsOffscreen }).Take(25).ToArray() });
                return true;
            }, IntPtr.Zero);
            return Program.Json.Serialize(new { browserHandle = handle.ToInt64(), browserPid = browserPid, foreground = GetForegroundWindow().ToInt64(), enabled = IsWindowEnabled(handle), minimized = IsIconic(handle), rootName = root == null ? "" : root.Current.Name, rootFramework = root == null ? "" : root.Current.FrameworkId, navigationError = navigationError, accessibilityProbes = accessibilityProbes, children = children, nativeChildren = nativeChildren, windows = windows, controls = controls });
        }

        private bool IsMatchingBrowserFrame(IntPtr window) {
            if (!IsWindowVisible(window) || GetWindow(window, GW_OWNER) != IntPtr.Zero) return false;
            var className = new StringBuilder(128); GetClassName(window, className, className.Capacity);
            if (!className.ToString().StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal)) return false;
            uint id; GetWindowThreadProcessId(window, out id);
            if (browser.RequiredProcessId > 0 && id != browser.RequiredProcessId) return false;
            try {
                return Program.BrowserExeMatches(browser, Process.GetProcessById((int)id).MainModule.FileName);
            } catch { return false; }
        }
        private bool IsBrowserWindow(IntPtr window) {
            if (!IsMatchingBrowserFrame(window)) return false;
            try {
                // Picture-in-picture also uses Chrome_WidgetWin_1 but is not a
                // browser navigation surface. Never send shortcuts to it.
                var candidate = AutomationElement.FromHandle(window);
                return candidate.FindFirst(TreeScope.Descendants, new OrCondition(
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document),
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Tab))) != null;
            }
            catch { return false; }
        }
        private IntPtr BrowserWindow() {
            IntPtr active = GetForegroundWindow(); if (IsBrowserWindow(active)) return active;
            IntPtr result = IntPtr.Zero;
            EnumWindows(delegate(IntPtr candidate, IntPtr extra) { if (IsBrowserWindow(candidate)) { result = candidate; return false; } return true; }, IntPtr.Zero);
            return result;
        }
        private IntPtr AcquisitionWindow() {
            IntPtr ready = BrowserWindow();
            if (ready != IntPtr.Zero || !browser.IsOperaAir) return ready;
            var frames = new List<IntPtr>();
            EnumWindows(delegate(IntPtr candidate, IntPtr extra) { if (IsMatchingBrowserFrame(candidate)) frames.Add(candidate); return true; }, IntPtr.Zero);
            // This is only a candidate. Before tab creation or URL entry,
            // the focused native address field must prove navigation support.
            return frames.Count == 1 ? frames[0] : IntPtr.Zero;
        }
        private T Wait<T>(Func<T> read, Func<T, bool> ready, int timeout, string message) {
            var clock = Stopwatch.StartNew();
            do {
                CheckCanceled();
                T value;
                try { value = read(); if (ready(value)) return value; }
                catch (ElementNotAvailableException) { }
                catch (InvalidOperationException) { }
                Thread.Sleep(150);
            } while (clock.ElapsedMilliseconds < timeout);
            throw new InvalidOperationException(message);
        }
        private AutomationElement ById(AutomationElement node, string id) {
            if (node == null) return null;
            if (node == root && browser.Process == "msedge" &&
                (id == "devMode" || id == "loadUnpacked" || id == "backButton" || id == "closeButton"))
                return EdgeControl(id);
            var condition = new PropertyCondition(AutomationElement.AutomationIdProperty, id);
            return (node == root ? PageRoot() : node).FindFirst(TreeScope.Descendants, condition);
        }
        // Edge uses different switch IDs and exposes some actions only by name.
        // Never resolve them against the browser toolbar or an ordinary web page.
        private string EdgeAddress() {
            var bar = root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, "view_1017"));
            if (!IsNativeAddressField(bar)) return "";
            string value = ((ValuePattern)bar.GetCurrentPattern(ValuePattern.Pattern)).Current.Value;
            return IsManagementAddress(value, "edge://extensions/") ? value : "";
        }
        internal static string EdgeDetailsId(string address) {
            return Regex.Match(address ?? "", @"^edge://extensions/?\?id=([a-p]{32})\z").Groups[1].Value;
        }
        private AutomationElement EdgeDocument() {
            if (EdgeAddress().Length == 0) return null;
            return root.FindAll(TreeScope.Descendants, new AndCondition(
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document),
                new PropertyCondition(AutomationElement.AutomationIdProperty, "RootWebArea")))
                .Cast<AutomationElement>().Where(e => !e.Current.IsOffscreen).SingleOrDefault();
        }
        internal static bool EdgeLabel(string id, string label) {
            string text = (label ?? "").Trim().ToLowerInvariant();
            switch (id) {
                case "menu": return text == "extensions menu" || text == "меню расширений";
                case "loadUnpacked": return text == "load unpacked" || text == "загрузить распакованное расширение";
                case "backButton": return text == "back" || text == "назад";
                case "details": return text == "details" || text == "подробнее" || text == "сведения";
                default: return false;
            }
        }
        private AutomationElement EdgeControl(string id) {
            if (id == "closeButton") return null;
            var page = EdgeDocument();
            if (page == null) return null;
            if (id == "devMode")
                return page.FindFirst(TreeScope.Descendants, new OrCondition(
                    new PropertyCondition(AutomationElement.AutomationIdProperty, "dev-switch"),
                    new PropertyCondition(AutomationElement.AutomationIdProperty, "devMode")));
            return page.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button))
                .Cast<AutomationElement>().Where(e => !e.Current.IsOffscreen && (EdgeLabel(id, e.Current.Name)
                    || (id == "loadUnpacked" && e.Current.AutomationId == "loadUnpacked"))).SingleOrDefault();
        }
        private AutomationElement PageRoot() {
            if (root == null || browser.Process != "opera") return root;
            if (GetForegroundWindow() != handle && FolderDialog() == null) FocusBrowser();
            AutomationElement active = null;
            // Opera's window provider can retain an old Speed Dial document.
            // Rebind the visible management renderer after every navigation.
            EnumChildWindows(handle, delegate(IntPtr child, IntPtr extra) {
                if (!IsWindowVisible(child)) return true;
                var className = new StringBuilder(128); GetClassName(child, className, className.Capacity);
                if (!className.ToString().StartsWith("Chrome_RenderWidgetHostHWND", StringComparison.Ordinal)) return true;
                var candidate = AutomationElement.FromHandle(child);
                var developer = candidate.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, "devMode"));
                if (developer != null) { active = candidate; return false; }
                return true;
            }, IntPtr.Zero);
            return active ?? root;
        }
        private void FocusBrowser(bool allowRetry = false) {
            CheckCanceled();
            if (!IsMatchingBrowserFrame(handle)) throw new FocusFailure("The installation window is no longer available.");
            if (IsIconic(handle)) ShowWindow(handle, 9);
            if (GetForegroundWindow() != handle && !SetForegroundWindow(handle) && GetForegroundWindow() != handle) {
                report("Waiting for " + browser.Name + " to receive focus");
                try { AutomationElement.FromHandle(handle).SetFocus(); }
                catch (InvalidOperationException) { }
                catch (ElementNotAvailableException) { }
            }
            try {
                Wait(GetForegroundWindow, value => value == handle && IsMatchingBrowserFrame(value), 2500,
                    "Windows did not give " + browser.Name + " focus. Bring it to the front and retry. No keys were sent.");
            } catch (InvalidOperationException ex) {
                // Only retry before opening a tab. Never resume input on an unknown page.
                if (!allowRetry || retryFocus == null || !retryFocus(browser.Name)) throw new FocusFailure(ex.Message);
                FocusBrowser();
                if (FolderDialog() != null) throw new FocusFailure("A browser folder dialog is still open. It was left untouched.");
                return;
            }
            root = AutomationElement.FromHandle(handle);
        }
        private void Keys(string keys) {
            KeysToWindow(handle, keys);
        }
        private void KeysToWindow(IntPtr window, string keys) {
            CheckCanceled();
            if (window == IntPtr.Zero || (window != handle && window != ownedChooserWindow) || GetForegroundWindow() != window)
                throw new FocusFailure("The verified input window lost focus. No keys were sent.");
            var events = Chord(keys);
            if (SendInput((uint)events.Length, events, Marshal.SizeOf(typeof(NativeInput))) != events.Length) {
                var releases = events.Where(e => (e.data.keyboard.flags & 2) != 0).ToArray();
                SendInput((uint)releases.Length, releases, Marshal.SizeOf(typeof(NativeInput)));
                throw new InvalidOperationException("Browser keyboard command was not delivered completely.");
            }
        }
        private void OpenExtensionsPage() {
            bool recoverable = false;
            try {
                handle = browser.RequiredProcessId > 0 ? Wait(AcquisitionWindow, value => value != IntPtr.Zero, 20000, "The pinned test browser window is unavailable.") : AcquisitionWindow();
                if (handle != IntPtr.Zero) {
                    root = AutomationElement.FromHandle(handle);
                    if (FolderDialog() != null) throw new InvalidOperationException("A pre-existing browser folder chooser is open. It was left untouched; close it before retrying setup.");
                    recoverable = true;
                    FocusBrowser(true);
                    bool airWithoutTabs = browser.IsOperaAir && !IsBrowserWindow(handle);
                    string priorAddress = "";
                    if (airWithoutTabs) {
                        Keys("^l");
                        var field = Wait(() => AutomationElement.FocusedElement, IsNativeAddressField, 5000, "The Air window did not expose a verified native address field. No text was entered.");
                        priorAddress = ((ValuePattern)field.GetCurrentPattern(ValuePattern.Pattern)).Current.Value;
                        report("Air native navigation surface verified despite delayed document accessibility");
                    }
                    var before = NativeTabs().Select(TabKey).ToArray();
                    Keys("^t");
                    if (airWithoutTabs && before.Length == 0 && !String.IsNullOrEmpty(priorAddress)) {
                        // Air exposes the focused omnibox even when native tabs are missing.
                        // Require a transition from a populated bar. No tab lease without an ID.
                        Wait(() => AutomationElement.FocusedElement, field => GetForegroundWindow() == handle &&
                            IsNativeAddressField(field) && ((ValuePattern)field.GetCurrentPattern(ValuePattern.Pattern)).Current.Value == "",
                            4000, "Air did not focus a new, empty address bar. No URL was entered.");
                        CleanupWarning("Air did not expose tab IDs; the new setup tab will be left open.");
                    } else try {
                        string key = Wait(() => UniqueNewTab(before, NativeTabs().Select(TabKey)), value => value.Length > 0, 4000, "The new setup tab could not be identified safely.");
                        ownedTabs.Add(new TabLease { Window = handle, Key = key });
                    } catch (InvalidOperationException ex) { CleanupWarning(ex.Message); }
                } else {
                    if (browser.RequiredProcessId > 0) throw new InvalidOperationException("The pinned test browser window is unavailable. No default-profile browser was launched.");
                    recoverable = true;
                    OpenBootstrapWindow(false);
                }
                recoverable = true;
                NavigateToManagement();
            } catch (InvalidOperationException ex) {
                if (!recoverable || !browser.IsOperaAir || confirmAirRestart == null || browser.RequiredProcessId > 0) throw;
                report("Air startup/control detection failed: " + ex.Message);
                RestartAirForAccessibility();
            }
        }
        private void OpenBootstrapWindow(bool restoreSession) {
            string token = Guid.NewGuid().ToString("N");
            string logs = Path.Combine(Program.Root, "logs");
            if (Directory.Exists(Program.Root) && (File.GetAttributes(Program.Root) & FileAttributes.ReparsePoint) != 0) throw new InvalidOperationException("Setup application directory is a link.");
            if (Directory.Exists(logs) && (File.GetAttributes(logs) & FileAttributes.ReparsePoint) != 0) throw new InvalidOperationException("Setup log directory is a link.");
            Directory.CreateDirectory(logs);
            string file = Path.Combine(logs, "setup-tab-" + token + ".html");
            using (var stream = new FileStream(file, FileMode.CreateNew, FileAccess.Write))
            using (var writer = new StreamWriter(stream, Encoding.UTF8)) writer.Write("<!doctype html><meta charset=\"utf-8\"><title>Vhome-Assistant Setup " + token + "</title>");
            bootstrapFiles.Add(file);
            string arguments = "--force-renderer-accessibility=complete --new-window " + (restoreSession ? "--restore-last-session " : "") + "\"" + new Uri(file).AbsoluteUri + "\"";
            report("Opening a uniquely identified setup tab in the existing browser profile");
            Process.Start(new ProcessStartInfo(browser.Exe, arguments) { UseShellExecute = true });
            handle = Wait(() => {
                IntPtr found = IntPtr.Zero;
                EnumWindows(delegate(IntPtr candidate, IntPtr extra) {
                    if (!IsMatchingBrowserFrame(candidate)) return true;
                    var title = new StringBuilder(1024); GetWindowText(candidate, title, title.Capacity);
                    if (title.ToString().Contains(token)) { found = candidate; return false; }
                    return true;
                }, IntPtr.Zero);
                return found;
            }, value => value != IntPtr.Zero, 20000, "The browser did not expose the uniquely identified setup window.");
            FocusBrowser();
            var timer = Stopwatch.StartNew();
            var tab = NativeTabs().Where(item => (item.Current.Name ?? "").Contains(token)).ToArray();
            while (tab.Length == 0 && timer.ElapsedMilliseconds < 2500) {
                CheckCanceled();
                Thread.Sleep(150);
                tab = NativeTabs().Where(item => (item.Current.Name ?? "").Contains(token)).ToArray();
            }
            if (tab.Length == 1) ownedTabs.Add(new TabLease { Window = handle, Key = TabKey(tab[0]) });
            else CleanupWarning("The bootstrap tab identity is unavailable; it will not be closed blindly.");
        }
        private void NavigateToManagement() {
            FocusBrowser();
            report("Entering and verifying the extension management URL");
            Keys("^l");
            var address = Wait(() => AutomationElement.FocusedElement, IsNativeAddressField, 5000, "A native browser address field could not be verified.");
            Keys("^a");
            SendUnicode(browser.ExtensionsUrl);
            Wait(() => ((ValuePattern)address.GetCurrentPattern(ValuePattern.Pattern)).Current.Value, value => value == browser.ExtensionsUrl, 3000,
                "The browser address field did not retain the exact URL. Navigation was not submitted.");
            if (!Automation.Compare(AutomationElement.FocusedElement, address)) throw new InvalidOperationException("Address focus changed. Navigation was not submitted.");
            Keys("{ENTER}");
            RequestAccessibility();
            bool menuOpened = false;
            Wait(() => {
                root = AutomationElement.FromHandle(handle);
                var developer = ById(root, "devMode");
                if (developer == null && browser.Process == "msedge" && !menuOpened) {
                    var menu = EdgeControl("menu");
                    if (menu != null && menu.Current.IsEnabled) { Invoke(menu); menuOpened = true; }
                }
                return developer;
            }, value => value != null, 20000, "The extension management controls did not load after verified URL entry.");
        }
        private static NativeInput[] UnicodeInput(string value) {
            var input = new List<NativeInput>();
            foreach (char character in value) {
                input.Add(new NativeInput { type = 1, data = new InputData { keyboard = new KeyInput { scan = character, flags = 4 } } });
                input.Add(new NativeInput { type = 1, data = new InputData { keyboard = new KeyInput { scan = character, flags = 6 } } });
            }
            return input.ToArray();
        }
        private void SendUnicode(string value) {
            CheckCanceled();
            if (GetForegroundWindow() != handle || !IsNativeAddressField(AutomationElement.FocusedElement)) throw new InvalidOperationException("URL field lost verified focus. No text was sent.");
            var input = UnicodeInput(value);
            if (SendInput((uint)input.Length, input, Marshal.SizeOf(typeof(NativeInput))) != input.Length) {
                var releases = input.Where(e => (e.data.keyboard.flags & 2) != 0).ToArray();
                SendInput((uint)releases.Length, releases, Marshal.SizeOf(typeof(NativeInput)));
                throw new InvalidOperationException("URL text was not delivered completely.");
            }
        }
        private bool IsNativeChromeControl(AutomationElement element) {
            if (element == null || root == null || element.Current.ProcessId != root.Current.ProcessId) return false;
            for (var parent = element; parent != null; parent = TreeWalker.ControlViewWalker.GetParent(parent)) {
                if (parent.Current.ControlType == ControlType.Document) return false;
                if (Automation.Compare(parent, root)) return true;
            }
            return false;
        }
        private List<AutomationElement> NativeTabs() {
            root = AutomationElement.FromHandle(handle);
            return root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem)).Cast<AutomationElement>()
                .Where(IsNativeChromeControl).ToList();
        }
        private static string TabKey(AutomationElement tab) { return String.Join(",", tab.GetRuntimeId().Select(value => value.ToString(System.Globalization.CultureInfo.InvariantCulture))); }
        internal static string UniqueNewTab(IEnumerable<string> before, IEnumerable<string> after) {
            var added = after.Except(before, StringComparer.Ordinal).Distinct(StringComparer.Ordinal).ToArray();
            return added.Length == 1 ? added[0] : "";
        }
        private bool TabSelected(AutomationElement tab) {
            object pattern;
            if (tab.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern)) return ((SelectionItemPattern)pattern).Current.IsSelected;
            return false;
        }
        private void CleanupWarning(string message) { CleanupWarnings.Add(message); report("Cleanup warning: " + message); }
        internal static bool IsManagementAddress(string value, string expected) {
            Uri actual, target;
            return Uri.TryCreate(value, UriKind.Absolute, out actual) && Uri.TryCreate(expected, UriKind.Absolute, out target)
                && actual.Scheme.Equals(target.Scheme, StringComparison.OrdinalIgnoreCase) && actual.Host.Equals(target.Host, StringComparison.OrdinalIgnoreCase)
                && actual.AbsolutePath.TrimEnd('/').Equals(target.AbsolutePath.TrimEnd('/'), StringComparison.Ordinal);
        }
        private void CloseOpenedTabs() {
            cleaningUp = true;
            try {
                // A failed picker must not be left open merely because this
                // browser could not expose an owned tab runtime ID.
                if (chooserOpenedHere && ownedChooserWindow != IntPtr.Zero) {
                    try {
                        var chooser = FolderDialog();
                        if (chooser != null && new IntPtr(chooser.Current.NativeWindowHandle) == ownedChooserWindow) {
                            Invoke(ById(chooser, "2"));
                            Wait(FolderDialog, dialog => dialog == null, 3000, "The setup-owned chooser did not close.");
                        }
                    } catch (Exception ex) { CleanupWarning("Owned chooser: " + ex.Message); }
                }
                foreach (var lease in ownedTabs.AsEnumerable().Reverse()) {
                    try {
                        if (!IsBrowserWindow(lease.Window)) continue;
                        handle = lease.Window; FocusBrowser();
                        var chooser = FolderDialog();
                        if (chooser != null && ownedChooserWindow != IntPtr.Zero && new IntPtr(chooser.Current.NativeWindowHandle) == ownedChooserWindow) {
                            Invoke(ById(chooser, "2"));
                            Wait(FolderDialog, dialog => dialog == null, 3000, "The setup-owned chooser did not close.");
                        }
                        if (FolderDialog() != null) { CleanupWarning("An unowned folder dialog was retained; no tab close command was sent."); continue; }
                        var matches = NativeTabs().Where(item => TabKey(item) == lease.Key).ToArray();
                        if (matches.Length == 0) continue;
                        if (matches.Length != 1) { CleanupWarning("Setup tab identity is ambiguous; no tab was closed."); continue; }
                        var tab = matches[0]; object pattern;
                        if (!TabSelected(tab)) {
                            if (tab.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern)) ((SelectionItemPattern)pattern).Select();
                            else { CleanupWarning("The owned tab could not be selected safely."); continue; }
                        }
                        if (!TabSelected(tab)) { CleanupWarning("Owned tab selection could not be verified."); continue; }
                        Keys("^l");
                        var address = Wait(() => AutomationElement.FocusedElement, IsNativeAddressField, 3000, "Cleanup URL focus could not be verified.");
                        string value = ((ValuePattern)address.GetCurrentPattern(ValuePattern.Pattern)).Current.Value;
                        bool bootstrap = bootstrapFiles.Any(file => String.Equals(new Uri(file).AbsoluteUri, value, StringComparison.OrdinalIgnoreCase));
                        if (!bootstrap && !IsManagementAddress(value, browser.ExtensionsUrl)) { CleanupWarning("The setup tab was navigated elsewhere; it was left open."); continue; }
                        if (!TabSelected(tab)) { CleanupWarning("Tab selection changed before cleanup."); continue; }
                        Keys("^w");
                        Wait(() => !IsBrowserWindow(handle) || NativeTabs().All(item => TabKey(item) != lease.Key), done => done, 4000, "The owned setup tab did not close.");
                        ClosedTabs++;
                        report("Closed the verified setup tab; pre-existing tabs were retained");
                    } catch (Exception ex) { CleanupWarning(ex.GetType().Name + ": " + ex.Message); }
                }
                if (CleanupWarnings.Count == 0) foreach (string file in bootstrapFiles) { try { File.Delete(file); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
            } finally { cleaningUp = false; }
        }
        private void RestartAirForAccessibility() {
            if (browser.RequiredProcessId > 0) throw new InvalidOperationException("A pinned test browser cannot be restarted into a different profile.");
            if (!browser.IsOperaAir || confirmAirRestart == null || !confirmAirRestart())
                throw new InvalidOperationException("Opera Air needs a restart with accessibility support. Restart was not approved; no browser was closed.");
            CheckCanceled();
            var windows = new List<IntPtr>();
            var pids = new HashSet<int>();
            EnumWindows(delegate(IntPtr candidate, IntPtr extra) {
                // Recovery exists precisely because the accessibility tree can
                // be unavailable. Match native Air frames, not UIA documents.
                if (IsMatchingBrowserFrame(candidate)) {
                    uint pid; GetWindowThreadProcessId(candidate, out pid);
                    windows.Add(candidate); pids.Add((int)pid);
                }
                return true;
            }, IntPtr.Zero);
            if (windows.Count == 0) throw new InvalidOperationException("No matching Opera Air windows were found for the approved restart. No other browser was closed.");
            report("Restart approved; closing only Opera Air normally, without force");
            var confirmed = new HashSet<IntPtr>();
            foreach (var window in windows) {
                if (!PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero)) throw new InvalidOperationException("Opera Air could not be closed normally. No force-close was attempted.");
            }
            Wait(() => {
                ConfirmKnownAirTabWarnings(windows, pids, confirmed);
                return pids.All(pid => { try { return Process.GetProcessById(pid).HasExited; } catch (ArgumentException) { return true; } });
            }, value => value, 15000,
                "Opera Air did not exit normally. Resolve any unsaved-work prompt and retry. No process was killed.");
            handle = IntPtr.Zero; root = null;
            report("Reopening the existing Opera Air profile with accessibility support and session restoration");
            OpenBootstrapWindow(true);
            NavigateToManagement();
        }
        internal static bool KnownTabCloseWarning(IEnumerable<string> names) {
            var text = names.ToArray();
            return text.Contains("Close this window?") && text.Contains("Close window") && text.Contains("Cancel")
                && text.Any(t => Regex.IsMatch(t ?? "", @"\AYou are about to close a window with [0-9]+ tabs\. Are you sure\?\z"));
        }
        private void ConfirmKnownAirTabWarnings(List<IntPtr> windows, HashSet<int> pids, HashSet<IntPtr> confirmed) {
            EnumWindows(delegate(IntPtr candidate, IntPtr extra) {
                if (!IsWindowVisible(candidate) || confirmed.Contains(candidate) || !windows.Contains(GetWindow(candidate, GW_OWNER))) return true;
                uint pid; GetWindowThreadProcessId(candidate, out pid);
                if (!pids.Contains((int)pid)) return true;
                var dialog = AutomationElement.FromHandle(candidate);
                if (dialog.Current.Name != "Confirm close") return true;
                var controls = dialog.FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>().ToArray();
                if (!KnownTabCloseWarning(controls.Select(el => el.Current.Name))) return true;
                var close = controls.SingleOrDefault(el => el.Current.Name == "Close window" && el.Current.ControlType == ControlType.Button);
                if (close == null) return true;
                Invoke(close);
                confirmed.Add(candidate);
                report("Confirmed the standard Air tab-close warning; warning preferences left unchanged");
                return true;
            }, IntPtr.Zero);
        }
        private void RequestAccessibility() {
            if (!browser.IsOperaAir) return;
            root = AutomationElement.FromHandle(handle);
            if (ById(root, "devMode") != null) return;
            // Older Opera builds expose the active page through its renderer
            // window rather than the top-level UIA tree. Request that provider.
            EnumChildWindows(handle, delegate(IntPtr child, IntPtr extra) {
                var className = new StringBuilder(128); GetClassName(child, className, className.Capacity);
                if (className.ToString().StartsWith("Chrome_RenderWidgetHostHWND", StringComparison.Ordinal) && IsWindowVisible(child)) {
                    UIntPtr ignored;
                    IntPtr requested = SendMessageTimeout(child, 0x003D, IntPtr.Zero, new IntPtr(1), 2, 1000, out ignored);
                    accessibilityProbes.Add(new { handle = child.ToInt64(), delivered = requested != IntPtr.Zero, error = requested == IntPtr.Zero ? Marshal.GetLastWin32Error() : 0, result = ignored.ToUInt64() });
                    // NavigateToManagement polls all visible providers under one deadline.
                }
                return true;
            }, IntPtr.Zero);
            root = AutomationElement.FromHandle(handle);
        }
        private bool IsNativeAddressField(AutomationElement field) {
            if (field == null || (field.Current.ControlType != ControlType.Edit && field.Current.ControlType != ControlType.ComboBox) || !IsNativeChromeControl(field)) return false;
            object pattern;
            if (!field.TryGetCurrentPattern(ValuePattern.Pattern, out pattern) || ((ValuePattern)pattern).Current.IsReadOnly) return false;
            return true;
        }
        private void Invoke(AutomationElement element) {
            CheckCanceled();
            if (element == null || !element.Current.IsEnabled) throw new InvalidOperationException("Required browser control is unavailable.");
            object pattern;
            if (element.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)) { ((InvokePattern)pattern).Invoke(); return; }
            if (element.TryGetCurrentPattern(TogglePattern.Pattern, out pattern)) { ((TogglePattern)pattern).Toggle(); return; }
            throw new InvalidOperationException("Browser control has no supported activation action.");
        }
        private bool ToggleOn(AutomationElement element) {
            object pattern;
            if (element != null && element.TryGetCurrentPattern(TogglePattern.Pattern, out pattern)) return ((TogglePattern)pattern).Current.ToggleState == ToggleState.On;
            throw new InvalidOperationException("Browser switch state cannot be verified.");
        }
        private List<ExtensionCard> EdgeCards() {
            var page = EdgeDocument();
            if (page == null || EdgeDetailsId(EdgeAddress()).Length > 0)
                throw new InvalidOperationException("The Edge extensions list is not active.");
            var cards = new List<ExtensionCard>();
            foreach (AutomationElement item in page.FindAll(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem))) {
                var children = item.FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>().ToList();
                var texts = children.Where(e => e.Current.ControlType == ControlType.Text).Select(e => e.Current.Name).ToList();
                string name = texts.SingleOrDefault(text => ExtensionFiles.VersionOf(text) != null);
                if (name == null) continue;
                var buttons = children.Where(e => e.Current.ControlType == ControlType.Button).ToList();
                var toggle = buttons.SingleOrDefault(e => (bool)e.GetCurrentPropertyValue(AutomationElement.IsTogglePatternAvailableProperty));
                var details = buttons.SingleOrDefault(e => EdgeLabel("details", e.Current.Name));
                if (toggle == null || details == null) throw new InvalidOperationException("Edge extension controls are incomplete.");
                cards.Add(new ExtensionCard { Name = name, Version = ExtensionFiles.VersionOf(name), Id = DetailIdFromTexts(texts), Toggle = toggle, Details = details });
            }
            return cards;
        }
        private List<ExtensionCard> RawCards() {
            if (browser.Process == "msedge") return EdgeCards();
            var items = PageRoot().FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>().ToList();
            var cards = new List<ExtensionCard>();
            for (int i = 0; i < items.Count; i++) {
                if (items[i].Current.AutomationId != "name") continue;
                string name = items[i].Current.Name;
                var version = ExtensionFiles.VersionOf(name);
                if (version == null) continue;
                var card = new ExtensionCard { Name = name, Version = version, Id = "" };
                var identityText = new List<string>();
                for (int j = i + 1; j < items.Count; j++) {
                    if (items[j].Current.AutomationId == "name") break;
                    string text = items[j].Current.Name ?? "";
                    identityText.Add(text);
                    if (items[j].Current.AutomationId == "enableToggle") card.Toggle = items[j];
                    if (items[j].Current.AutomationId == "detailsButton") card.Details = items[j];
                }
                card.Id = DetailIdFromTexts(identityText);
                cards.Add(card);
            }
            return cards;
        }
        private List<ExtensionCard> Cards() {
            return Wait(IdentifyCards, value => value != null, 8000, "Extension list could not be read reliably after navigation.");
        }
        private List<ExtensionCard> IdentifyCards() {
            if (ById(root, "loadUnpacked") == null) {
                if (ById(root, "backButton") == null && ById(root, "closeButton") == null) return null;
                ReturnToList();
            }
            var cards = RawCards();
            if (cards.All(c => c.Id.Length == 32)) return cards;
            // Opera omits IDs from its list view. Resolve them from each Details
            // page, then bind the fresh list controls after navigating back.
            var identities = new List<string>();
            for (int i = 0; i < cards.Count; i++) {
                var fresh = RawCards();
                if (!fresh.Select(c => c.Name).SequenceEqual(cards.Select(c => c.Name))) throw new InvalidOperationException("Extension list changed during identification.");
                if (fresh[i].Id.Length == 32) { identities.Add(fresh[i].Id); continue; }
                Invoke(fresh[i].Details);
                try { identities.Add(Wait(ReadDetailsId, id => id.Length == 32, 4000, "Extension ID could not be verified in Details.")); }
                finally { ReturnToList(); }
            }
            var result = RawCards();
            if (!result.Select(c => c.Name).SequenceEqual(cards.Select(c => c.Name))) throw new InvalidOperationException("Extension list changed after identification.");
            for (int i = 0; i < result.Count; i++) result[i].Id = identities[i];
            return result;
        }
        private string ReadDetailsId() {
            if (browser.Process == "msedge") return EdgeDetailsId(EdgeAddress());
            var page = PageRoot();
            var document = page.Current.ControlType == ControlType.Document ? page : ById(page, "viewManager") ?? ById(page, "RootWebArea") ?? page;
            if (document == null) return "";
            return DetailIdFromTexts(document.FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>()
                .Where(el => el.Current.ControlType == ControlType.Text)
                .Select(el => el.Current.Name));
        }
        internal static string DetailIdFromTexts(IEnumerable<string> texts) {
            var ids = texts.SelectMany(text => Regex.Matches(text ?? "", @"(?<![a-z])[a-p]{32}(?![a-z])").Cast<Match>().Select(m => m.Value)).Distinct().ToArray();
            return ids.Length == 1 ? ids[0] : "";
        }
        private void ReturnToList() {
            var back = ById(root, "backButton") ?? ById(root, "closeButton");
            if (back != null) Invoke(back);
            else throw new InvalidOperationException("The verified Details back control is unavailable. Browser history was left unchanged.");
            Wait(() => ById(root, "loadUnpacked"), value => value != null, 5000, "Could not return to extension management.");
        }
        private AutomationElement FolderDialog() {
            AutomationElement result = null;
            EnumWindows(delegate(IntPtr candidate, IntPtr extra) {
                IntPtr owner = GetWindow(candidate, GW_OWNER);
                bool owned = false;
                for (int depth = 0; owner != IntPtr.Zero && depth < 8; depth++, owner = GetWindow(owner, GW_OWNER)) {
                    if (owner == handle) { owned = true; break; }
                }
                var className = new StringBuilder(128); GetClassName(candidate, className, className.Capacity);
                // Windows may broker the picker in a different process. Ownership,
                // not a shared PID, binds the dialog to the chosen browser window.
                if (owned && IsWindowVisible(candidate) && className.ToString() == "#32770") {
                    var dialog = AutomationElement.FromHandle(candidate);
                    if (ById(dialog, "1152") != null) { result = dialog; return false; }
                }
                return true;
            }, IntPtr.Zero);
            return result;
        }
        internal static bool RequiresDirectoryVerification(BrowserInfo target) {
            return target.Process == "chrome" || target.Process == "opera" || target.Process == "msedge";
        }
        private void SelectFolder() {
            var dialog = Wait(FolderDialog, value => value != null, 7000, "Extension folder chooser did not appear.");
            if (chooserOpenedHere) ownedChooserWindow = new IntPtr(dialog.Current.NativeWindowHandle);
            if (RequiresDirectoryVerification(browser)) { SelectVerifiedFolder(dialog); return; }
            var content = ById(dialog, "ContentText");
            if (content != null) {
                string message = (content.Current.Name ?? "").Replace("\\\\", "\\").Replace('/', '\\');
                var ok = ById(dialog, "CommandButton_1");
                if ((message.IndexOf(Program.Target, StringComparison.OrdinalIgnoreCase) >= 0
                        || message.IndexOf(Program.LegacyTarget, StringComparison.OrdinalIgnoreCase) >= 0)
                    && (message.IndexOf("Path does not exist", StringComparison.OrdinalIgnoreCase) >= 0
                        || message.IndexOf("folder name is not valid", StringComparison.OrdinalIgnoreCase) >= 0) && ok != null) {
                    Invoke(ok);
                    Wait(() => { var item = ById(FolderDialog(), "1152"); return item != null && item.Current.IsEnabled; }, value => value, 3000, "Folder path error did not close.");
                    dialog = FolderDialog();
                } else throw new InvalidOperationException("An unexpected dialog blocked the extension chooser. It was not accepted.");
            }
            var input = ById(dialog, "1152");
            object valuePattern;
            if (input == null || !input.TryGetCurrentPattern(ValuePattern.Pattern, out valuePattern)) throw new InvalidOperationException("Folder path control is unavailable.");
            // The field assignment replaces stale/prefilled text instead of appending.
            TypeExactPath(dialog, input);
            Invoke(ById(dialog, "1"));
            var clock = Stopwatch.StartNew();
            while (clock.ElapsedMilliseconds < 7000) {
                CheckCanceled();
                Thread.Sleep(200);
                dialog = FolderDialog();
                if (dialog == null) { FocusBrowser(); return; }
                bool atTarget = dialog.FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>()
                    .Any(el => (el.Current.Name ?? "").IndexOf(Program.Target, StringComparison.OrdinalIgnoreCase) >= 0 && el.Current.AutomationId == "1001");
                if (atTarget) {
                    Invoke(ById(dialog, "1"));
                    Wait(FolderDialog, value => value == null, 7000, "Folder confirmation did not finish. No other dialogs were accepted.");
                    FocusBrowser();
                    return;
                }
            }
            throw new InvalidOperationException("Folder chooser did not confirm the exact install path.");
        }
        private bool IsChooserField(AutomationElement field, AutomationElement dialog) {
            if (field == null || dialog == null || field.Current.ProcessId != dialog.Current.ProcessId) return false;
            if (field.Current.ControlType != ControlType.Edit && field.Current.ControlType != ControlType.ComboBox) return false;
            object pattern;
            if (!field.TryGetCurrentPattern(ValuePattern.Pattern, out pattern) || ((ValuePattern)pattern).Current.IsReadOnly) return false;
            for (var node = field; node != null; node = TreeWalker.ControlViewWalker.GetParent(node)) {
                if (node.Current.ControlType == ControlType.Document) return false;
                if (Automation.Compare(node, dialog)) return true;
            }
            return false;
        }
        internal static bool ChooserAddressIds(IEnumerable<string> ids) {
            var values = ids.ToArray();
            return !values.Contains("1152") && (values.Contains("41477") || values.Contains("AddressBandRoot") || values.Contains("1001"));
        }
        internal static bool ChooserNameIds(IEnumerable<string> ids) {
            var values = ids.ToArray();
            return values.Contains("1152") && !values.Any(id => id == "41477" || id == "AddressBandRoot" || id == "SearchEditBox");
        }
        private bool IsChooserNameFocus(AutomationElement field, AutomationElement dialog) {
            if (!IsChooserField(field, dialog)) return false;
            var ids = new List<string>();
            for (var node = field; node != null && !Automation.Compare(node, dialog); node = TreeWalker.ControlViewWalker.GetParent(node)) ids.Add(node.Current.AutomationId);
            return ChooserNameIds(ids);
        }
        private bool IsChooserAddress(AutomationElement field, AutomationElement dialog) {
            if (!IsChooserField(field, dialog)) return false;
            var ids = new List<string>();
            for (var node = field; node != null && !Automation.Compare(node, dialog); node = TreeWalker.ControlViewWalker.GetParent(node)) ids.Add(node.Current.AutomationId);
            return ChooserAddressIds(ids);
        }
        private void FocusOwnedChooser() {
            var dialog = FolderDialog();
            if (dialog == null || ownedChooserWindow == IntPtr.Zero || new IntPtr(dialog.Current.NativeWindowHandle) != ownedChooserWindow)
                throw new InvalidOperationException("The installer-owned folder chooser could not be verified.");
            SetForegroundWindow(ownedChooserWindow);
            Wait(GetForegroundWindow, window => window == ownedChooserWindow, 3000, "The owned folder chooser could not receive focus. No keys were sent.");
        }
        private AutomationElement ChooserAddress(AutomationElement dialog) {
            FocusOwnedChooser();
            KeysToWindow(ownedChooserWindow, "^l");
            return Wait(() => AutomationElement.FocusedElement, field => IsChooserAddress(field, dialog), 3000,
                "The native chooser address field could not be distinguished from the folder-name field.");
        }
        private void SelectVerifiedFolder(AutomationElement dialog) {
            string phase = "navigate", observed = "";
            try {
                var address = ChooserAddress(dialog);
                KeysToWindow(ownedChooserWindow, "^a");
                if (!Automation.Compare(AutomationElement.FocusedElement, address)) throw new InvalidOperationException("Chooser address focus changed before typing.");
                var input = UnicodeInput(Program.Target);
                if (SendInput((uint)input.Length, input, Marshal.SizeOf(typeof(NativeInput))) != input.Length) {
                    var releases = input.Where(item => (item.data.keyboard.flags & 2) != 0).ToArray();
                    SendInput((uint)releases.Length, releases, Marshal.SizeOf(typeof(NativeInput)));
                    throw new InvalidOperationException("Chooser address input was incomplete.");
                }
                Wait(() => ((ValuePattern)address.GetCurrentPattern(ValuePattern.Pattern)).Current.Value, Program.ExactInstallPath, 3000, "Chooser address text did not retain the exact target.");
                if (!Automation.Compare(AutomationElement.FocusedElement, address)) throw new InvalidOperationException("Chooser address focus changed before navigation.");
                KeysToWindow(ownedChooserWindow, "{ENTER}");
                // Leave address editing before reading it again: an uncommitted
                // typed path is not proof of the shell's current folder.
                var confirm = Wait(() => ById(dialog, "1"), button => button != null && button.Current.IsEnabled, 5000, "Folder confirmation is unavailable.");
                confirm.SetFocus();
                phase = "verify current folder";
                bool current = Wait(() => {
                    var field = ChooserAddress(dialog);
                    observed = ((ValuePattern)field.GetCurrentPattern(ValuePattern.Pattern)).Current.Value;
                    ById(dialog, "1").SetFocus();
                    return Program.ExactInstallPath(observed);
                }, match => match, 10000, "The current chooser folder was not the requested extension directory.");
                if (!current) throw new InvalidOperationException("Current folder was not confirmed.");
                report(browser.Name + " chooser current folder verified: " + observed);
                phase = "clear stale folder name";
                var name = ById(dialog, "1152");
                if (!IsChooserField(name, dialog)) throw new InvalidOperationException("The native folder-name field is unavailable.");
                name.SetFocus();
                // Some shell versions focus the editable child of the filename
                // combo. Wait for that owned field rather than comparing proxies.
                Wait(() => AutomationElement.FocusedElement, field => IsChooserNameFocus(field, dialog), 4000, "Folder-name editable focus could not be verified.");
                FocusOwnedChooser();
                if (!IsChooserNameFocus(AutomationElement.FocusedElement, dialog)) throw new InvalidOperationException("Folder-name focus changed before clearing.");
                KeysToWindow(ownedChooserWindow, "^a");
                if (!IsChooserNameFocus(AutomationElement.FocusedElement, dialog)) throw new InvalidOperationException("Folder-name focus changed before deleting stale text.");
                KeysToWindow(ownedChooserWindow, "{BACKSPACE}");
                Wait(() => ((ValuePattern)ById(dialog, "1152").GetCurrentPattern(ValuePattern.Pattern)).Current.Value, value => value.Length == 0, 3000, "Stale folder-name text did not clear.");
                phase = "confirm current folder";
                confirm = ById(dialog, "1");
                confirm.SetFocus();
                var nameValue = (ValuePattern)ById(dialog, "1152").GetCurrentPattern(ValuePattern.Pattern);
                if (nameValue.Current.Value.Length != 0 || !Program.ExactInstallPath(observed)) throw new InvalidOperationException("Folder confirmation state changed; nothing was submitted.");
                Invoke(confirm);
                Wait(FolderDialog, remaining => remaining == null, 15000, "The browser did not complete selection of the verified current folder.");
                FocusBrowser();
                report(browser.Name + " folder selection confirmed");
            } catch (OperationCanceledException) { throw; }
            catch (Exception ex) { throw new InvalidOperationException(browser.Name + " folder picker stage '" + phase + "', last folder '" + observed + "': " + ex.Message, ex); }
        }
        private bool VerifyPath(ExtensionCard card) {
            if (card.Details == null) return false;
            Invoke(card.Details);
            bool matched = false;
            try {
                matched = Wait(() => {
                    bool edge = browser.Process == "msedge";
                    if (edge && EdgeDetailsId(EdgeAddress()) != card.Id) return false;
                    var page = edge ? EdgeDocument() : PageRoot();
                    return page != null && page.FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>()
                        .Any(el => Program.ExactInstallPath(el.Current.Name) || Program.ExactInstallPath(el.Current.HelpText));
                }, value => value, 4000, "Installed extension source path was not confirmed.");
            } catch (InvalidOperationException) {
                matched = false;
                var observed = PageRoot().FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition).Cast<AutomationElement>()
                    .Select(el => el.Current.Name ?? "").Where(name => name.Contains("Assistant") && (name.Contains("\\") || name.Contains("/"))).Distinct().Take(3);
                foreach (string path in observed) report("Source path shown by browser: " + path);
            } finally {
                ReturnToList();
            }
            return matched;
        }
        internal string Install(string version, bool unchanged) {
            try { return InstallCore(version, unchanged); }
            finally { CloseOpenedTabs(); }
        }
        private string InstallCore(string version, bool unchanged) {
            string expectedName = ExtensionFiles.Prefix + version;
            var expectedVersion = new System.Version(version);
            if (!browser.Supported) throw new InvalidOperationException("Unsupported browser.");
            report("Browser executable: " + browser.Exe);
            report("Opening " + browser.Name + " in its existing profile");
            OpenExtensionsPage();
            var developer = ById(root, "devMode");
            InitialDeveloperMode = ToggleOn(developer);
            report("Developer mode initially: " + (InitialDeveloperMode.Value ? "on" : "off"));
            if (!ToggleOn(developer)) { Invoke(developer); Wait(() => ToggleOn(ById(root, "devMode")), value => value, 3000, "Developer mode did not turn on."); }
            Wait(() => ById(root, "loadUnpacked"), value => value != null, 5000, "Load unpacked control is unavailable.");
            var previous = Cards();
            if (previous.Any(c => { System.Version found; return System.Version.TryParse(c.Version, out found) && found > expectedVersion; }))
                throw new InvalidOperationException("A newer Assistant is present in this browser. Installing an older release was refused.");
            var before = new HashSet<string>(previous.Select(c => c.Id), StringComparer.Ordinal);
            string chosen = null;
            if (unchanged) {
                bool first = true;
                foreach (var card in previous.Where(c => c.Name == expectedName)) {
                    var current = first ? card : Cards().Single(c => c.Id == card.Id && c.Name == expectedName);
                    first = false;
                    if (VerifyPath(current)) {
                        chosen = card.Id;
                        report("Existing " + expectedName + " verified at the install path; no reload needed.");
                        break;
                    }
                }
            }
            if (chosen == null) {
                report("Loading " + expectedName);
                if (FolderDialog() == null) { Invoke(ById(root, "loadUnpacked")); chooserOpenedHere = true; }
                SelectFolder();
                var candidates = Wait(() => Cards().Where(c => c.Name == expectedName).ToList(), value => value.Count > 0, 10000, "Assistant did not appear in the extension list.");
                bool first = true;
                foreach (var candidate in candidates.OrderBy(c => before.Contains(c.Id) ? 1 : 0)) {
                    var current = first ? candidate : Cards().Single(c => c.Id == candidate.Id && c.Name == expectedName);
                    first = false;
                    if (VerifyPath(current)) { chosen = candidate.Id; break; }
                }
            }
            if (chosen == null) throw new InvalidOperationException("Extension version appeared, but its install path was not verified. No existing assistants were disabled.");
            var installed = Cards().Single(c => c.Id == chosen && c.Name == expectedName);
            if (!ToggleOn(installed.Toggle)) { Invoke(installed.Toggle); Wait(() => ToggleOn(Cards().Single(c => c.Id == chosen).Toggle), value => value, 3000, "Assistant is not enabled."); }
            report("Verified extension version, source folder and enabled state");
            foreach (var old in previous.Where(c => c.Id != chosen).ToList()) {
                System.Version oldVersion;
                if (System.Version.TryParse(old.Version, out oldVersion) && oldVersion > expectedVersion) {
                    report("A newer Assistant is present; it was left unchanged");
                    continue;
                }
                var currentOld = Cards().Single(c => c.Id == old.Id);
                if (ToggleOn(currentOld.Toggle)) {
                    Invoke(currentOld.Toggle);
                    string oldId = old.Id;
                    Wait(() => !ToggleOn(Cards().Single(c => c.Id == oldId).Toggle), value => value, 3000, "Previous Assistant could not be disabled.");
                    report("Previous Assistant disabled, not removed: " + old.Version);
                }
            }
            return chosen;
        }
        internal string VerifyExisting() {
            try { return VerifyExistingCore(); }
            finally { CloseOpenedTabs(); }
        }
        private string VerifyExistingCore() {
            OpenExtensionsPage();
            foreach (var candidate in Cards().Where(c => c.Name == Program.ExtensionName).ToList()) {
                if (!VerifyPath(Cards().Single(c => c.Id == candidate.Id))) continue;
                var current = Cards().Single(c => c.Id == candidate.Id);
                if (!ToggleOn(current.Toggle)) throw new InvalidOperationException("Assistant is installed but disabled. Verification did not change it.");
                report("Verified extension version, source folder and enabled state; no installation or switches changed");
                return candidate.Id;
            }
            throw new InvalidOperationException("No enabled Assistant with the exact required source folder was verified.");
        }
    }
}
