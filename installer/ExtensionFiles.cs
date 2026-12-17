// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Collections.Generic;
using System.Linq;
using System.Web.Script.Serialization;

namespace AssistantSetup {
    internal static class ExtensionFiles {
        internal const string Prefix = "Vhome-Assistant-";
        internal static string VersionOf(string name) {
            const string legacy = "Assistant - ";
            if (String.IsNullOrEmpty(name)) return null;
            string prefix = name.StartsWith(Prefix, StringComparison.Ordinal) ? Prefix : legacy;
            if (!name.StartsWith(prefix, StringComparison.Ordinal)) return null;
            string value = name.Substring(prefix.Length);
            return System.Text.RegularExpressions.Regex.IsMatch(value, @"^[0-9]+\.[0-9]+\.[0-9]+\z") ? value : null;
        }
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        internal static readonly string[] Files = { "manifest.json", "background.js", "content.js", "vhome-adapter.js", "address-db.js", "korter-address-db.js", "updates.js", "popup.html", "popup.js", "vhome.png", "LICENSE", "NOTICE.txt" };
        internal static Dictionary<string, byte[]> Validate(byte[] bytes, string version) {
            var result = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
            using (var memory = new MemoryStream(bytes))
            using (var zip = new ZipArchive(memory, ZipArchiveMode.Read)) {
                foreach (var entry in zip.Entries) {
                    if (!Files.Contains(entry.FullName, StringComparer.Ordinal) || result.ContainsKey(entry.FullName))
                        throw new InvalidDataException("Unexpected or duplicate archive entry: " + entry.FullName);
                    if (entry.Length <= 0 || entry.Length > 20000000) throw new InvalidDataException("Invalid extension file size.");
                    using (var source = entry.Open()) using (var output = new MemoryStream()) { CopyBounded(source, output, entry.Length); result.Add(entry.FullName, output.ToArray()); }
                }
            }
            if (result.Count != Files.Length || Files.Any(f => !result.ContainsKey(f))) throw new InvalidDataException("Incomplete extension payload.");
            var manifest = Json.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(result["manifest.json"]).TrimStart('\ufeff'));
            if (Convert.ToString(manifest["version"]) != version || Convert.ToString(manifest["name"]) != Prefix + version)
                throw new InvalidDataException("Unexpected extension name or version.");
            return result;
        }
        internal static void CopyBounded(Stream source, Stream output, long limit) {
            byte[] buffer = new byte[32768];
            int count;
            while ((count = source.Read(buffer, 0, buffer.Length)) > 0) {
                limit -= count;
                if (limit < 0) throw new InvalidDataException("File size limit exceeded.");
                output.Write(buffer, 0, count);
            }
        }

        // Only ordinary version/name changes are automatic. A permissions or
        // manifest change needs a new installer, even with a valid signature.
        internal static string Policy(string manifest) {
            var map = Json.Deserialize<Dictionary<string,object>>(manifest.TrimStart('\ufeff'));
            foreach (string key in new[] {"version", "name", "description"}) map.Remove(key);
            return Json.Serialize(map);
        }

        internal static string Install(string root, byte[] bytes, string version, bool updating) {
            var payload = Validate(bytes, version);
            string target = Path.Combine(root, "extension");
            Directory.CreateDirectory(root);
            if ((File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("Application folder is a link.");
            using (File.Open(Path.Combine(root, ".install.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)) {
                return Swap(root, target, version, updating, payload);
            }
        }

        private static string Swap(string Root, string Target, string Version, bool updating, Dictionary<string,byte[]> payload) {
            if (Directory.Exists(Target) && (File.GetAttributes(Target) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("Install folder is a link. No files were changed.");
            string installedManifest = Path.Combine(Target, "manifest.json");
            if (updating) {
                if (!File.Exists(installedManifest)) throw new InvalidDataException("Setup is required.");
                var existing = File.ReadAllText(installedManifest);
                if (Policy(existing) != Policy(Encoding.UTF8.GetString(payload["manifest.json"])))
                    throw new InvalidDataException("Manifest change: run Setup.");
                var old = Json.Deserialize<Dictionary<string,object>>(existing);
                if (VersionOf(Convert.ToString(old["name"])) != Convert.ToString(old["version"]) ||
                    new System.Version(Convert.ToString(old["version"])) >= new System.Version(Version))
                    throw new InvalidDataException("Refusing a non-upgrade.");
            }
            if (File.Exists(installedManifest)) {
                var installed = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(installedManifest));
                System.Version current, proposed;
                if (System.Version.TryParse(Convert.ToString(installed["version"]), out current) && System.Version.TryParse(Version, out proposed) && current > proposed)
                    throw new InvalidOperationException("A newer version is already installed. Downgrade was refused.");
                bool identical = payload.All(pair => File.Exists(Path.Combine(Target, pair.Key)) && File.ReadAllBytes(Path.Combine(Target, pair.Key)).SequenceEqual(pair.Value));
                if (identical) return "unchanged";
            }
            string stage = Path.Combine(Root, "staging-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            foreach (var pair in payload) File.WriteAllBytes(Path.Combine(stage, pair.Key), pair.Value);
            string backup = "";
            if (Directory.Exists(Target)) {
                backup = Path.Combine(Root, "backups", DateTime.UtcNow.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 8));
                if (Directory.Exists(Path.GetDirectoryName(backup)) && (File.GetAttributes(Path.GetDirectoryName(backup)) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidOperationException("Backup folder is a link. No installed files were moved.");
                Directory.CreateDirectory(Path.GetDirectoryName(backup));
                Directory.Move(Target, backup);
            }
            try { Directory.Move(stage, Target); }
            catch { if (backup.Length > 0 && !Directory.Exists(Target)) Directory.Move(backup, Target); throw; }
            return backup;
        }
    }
}
