// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using AssistantSetup;

class UpdateTest {
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static void Check(bool ok, string label) {
        if (!ok) throw new Exception("FAILED: " + label);
        Console.WriteLine("PASS " + label);
    }
    static void Reject(Action action, string message) {
        try { action(); }
        catch (InvalidDataException) { Check(true, message); return; }
        throw new Exception("Unexpected acceptance: " + message);
    }
    static void Main(string[] args) {
        string root = args[0], version = Channel.Version, repo = Channel.Repository;
        if (args.Length == 3) {
            // Opt-in live test with two published packages in a new, isolated root.
            if (Directory.Exists(root)) throw new Exception("Use an empty, new test path.");
            var older = File.ReadAllBytes(args[1]);
            var newer = File.ReadAllBytes(args[2]);
            string from = Path.GetFileNameWithoutExtension(args[1]).Substring(ExtensionFiles.Prefix.Length);
            string to = Path.GetFileNameWithoutExtension(args[2]).Substring(ExtensionFiles.Prefix.Length);
            string used;
            Check(UpdateHost.PrepareSetup(root,newer,to,null,Console.WriteLine,out used) == "" && used == to, "clean install");
            bool prevented = false;
            try { ExtensionFiles.Install(root,older,from,false); }
            catch (InvalidOperationException ex) { prevented = ex.Message.Contains("Downgrade was refused"); }
            Check(prevented, "reproduced old installer refusal");
            Check(UpdateHost.PrepareSetup(root,older,from,UpdateHost.Download,Console.WriteLine,out used) == "unchanged" && used == to, "signed repair from GitHub");
            Check(UpdateHost.PrepareSetup(root,older,from,null,Console.WriteLine,out used) == "unchanged" && used == to, "offline repair from verified cache");
            Check(Directory.GetDirectories(root).Length == 1 && Directory.Exists(Path.Combine(root,"extension")), "one shared installation after repair");
            Check(ExtensionFiles.Validate(newer,to).All(p=>File.ReadAllBytes(Path.Combine(root,"extension",p.Key)).SequenceEqual(p.Value)), "no newer files overwritten");
            return;
        }
        Check(ExtensionFiles.VersionOf("Vhome-Assistant-" + version) == version, "new extension name");
        Check(ExtensionFiles.VersionOf("Assistant - 0.6.83") == "0.6.83", "legacy extension name");
        Check(ExtensionFiles.VersionOf("Assistant - notes") == null &&
              ExtensionFiles.VersionOf("Vhome-Assistant-0.6.84-other") == null, "unrelated extensions ignored");
        byte[] zip = File.ReadAllBytes(Path.Combine(root,"Vhome-Assistant-" + version + ".zip"));
        byte[] index = File.ReadAllBytes(Path.Combine(root,"assistant.json"));
        var request = new Request { action = "check", installed = "0.6.84", version = version };
        var target = Path.Combine(root,"extension");
        var content = ExtensionFiles.Validate(zip,version);
        var old = Json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(content["manifest.json"]));
        old["version"] = request.installed;
        old["name"] = "Vhome-Assistant-" + request.installed;
        var file = Path.Combine(target,"manifest.json");
        if (args.Length == 2) {
            var previous = Path.GetFileNameWithoutExtension(args[1]).Substring(ExtensionFiles.Prefix.Length);
            var original = File.ReadAllBytes(args[1]);
            ExtensionFiles.Install(root,original,previous,false);
            request.installed = previous;
            Func<string,int,byte[]> local = (url,limit) => {
                if (url == "https://github.com/" + repo + "/releases/latest/download/assistant.json") return index;
                if (url == "https://github.com/" + repo + "/releases/download/v" + version + "/" + ExtensionFiles.Prefix + version + ".zip") return zip;
                throw new Exception("Unexpected release request");
            };
            Func<string> simulate = () => Json.Serialize(UpdateHost.Run(root,request,local,repo,Channel.PublicKey));
            Check(simulate().Contains("available"), "production update offered: " + previous + " to " + version);
            request.action = "apply";
            Check(simulate().Contains("reload"), "production signature and installation accepted");
            Check(content.All(p=>File.ReadAllBytes(Path.Combine(target,p.Key)).SequenceEqual(p.Value)), "all installed bytes match");
            var backup = Directory.GetDirectories(Path.Combine(root,"backups")).Single();
            Check(ExtensionFiles.Validate(original,previous).All(p=>File.ReadAllBytes(Path.Combine(backup,p.Key)).SequenceEqual(p.Value)), "previous version backed up intact");
            request.installed = version;
            request.action = "check";
            Check(simulate().Contains("current"), "second check is idempotent");
            return;
        }
        Directory.CreateDirectory(target);
        File.WriteAllText(file,Json.Serialize(old));
        var source = (byte[])zip.Clone();
        var descriptor = (byte[])index.Clone();
        int downloads = 0;
        Func<string,int,byte[]> get = (url,limit) => {
            if (url.EndsWith("/latest/download/assistant.json")) return descriptor;
            if (url.EndsWith("/download/v" + version + "/Vhome-Assistant-" + version + ".zip")) { downloads++; return source; }
            throw new Exception("Unexpected URL: " + url);
        };
        Func<string> run = () => Json.Serialize(UpdateHost.Run(root,request,get,repo,Channel.PublicKey));
        Check(run().Contains("available") && downloads == 0, "check verifies release without downloading ZIP");
        repo = "other/channel";
        Reject(()=>run(), "wrong repository");
        repo = Channel.Repository;
        var bad = Json.Deserialize<Release>(Encoding.UTF8.GetString(index));
        bad.signature = Convert.ToBase64String(new byte[384]);
        descriptor = Encoding.UTF8.GetBytes(Json.Serialize(bad));
        Reject(()=>run(), "forged signature");
        descriptor = index;
        request.action = "apply";
        request.version = "0.0.1";
        Reject(()=>run(), "release changed during update");
        request.version = version;
        source[5] ^= 1;
        Reject(()=>run(), "tampered ZIP");
        source = zip;
        Check(File.ReadAllText(file).Contains(request.installed), "original left intact on failure");
        old["permissions"] = new[] {"storage"};
        File.WriteAllText(file,Json.Serialize(old));
        Reject(()=>run(), "changed permissions");
        old = Json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(content["manifest.json"]));
        old["version"] = request.installed;
        old["name"] = "Vhome-Assistant-" + request.installed;
        File.WriteAllText(file,Json.Serialize(old));
        using (File.Open(Path.Combine(root, ".install.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)) {
            bool blocked = false;
            try { run(); } catch (IOException) { blocked = true; }
            Check(blocked && File.ReadAllText(file).Contains(request.installed), "concurrent installer preserves existing extension");
        }
        Check(run().Contains("reload") && File.ReadAllBytes(file).SequenceEqual(content["manifest.json"]), "signed version installed");
        Check(Directory.GetDirectories(Path.Combine(root,"backups")).Length == 1, "one backup");
        Check(run().Contains("reload"), "already updated by another browser");
        request.installed = version;
        Check(run().Contains("current"), "same version not installed twice");
        var legacy = "0.6.84";
        byte[] bundled;
        using (var ms = new MemoryStream()) {
            using (var archive = new System.IO.Compression.ZipArchive(ms,System.IO.Compression.ZipArchiveMode.Create,true))
                foreach (var pair in content) {
                    var bytes = pair.Key == "manifest.json" ? Encoding.UTF8.GetBytes(Json.Serialize(old)) : pair.Value;
                    using (var stream = archive.CreateEntry(pair.Key).Open()) stream.Write(bytes,0,bytes.Length);
                }
            bundled = ms.ToArray();
        }
        string effective;
        Func<string,int,byte[]> offline = (url,limit) => { throw new IOException("Offline"); };
        Check(UpdateHost.PrepareSetup(root,bundled,legacy,offline,Console.WriteLine,out effective) == "unchanged" && effective == version, "auto-updated files reused offline");
        string cache = Path.Combine(root,"repair.pkg");
        var damaged = File.ReadAllBytes(cache);
        damaged[damaged.Length-1] ^= 1;
        File.WriteAllBytes(cache,damaged);
        Reject(()=>UpdateHost.PrepareSetup(root,bundled,legacy,offline,Console.WriteLine,out effective), "damaged cache cannot authorize repair");
        Func<string,int,byte[]> pinned = (url,limit) => {
            var prefix = "https://github.com/" + repo + "/releases/download/v" + version + "/";
            if (url == prefix+"assistant.json") return descriptor;
            if (url == prefix+ExtensionFiles.Prefix+version+".zip") return source;
            throw new Exception("Unexpected repair request");
        };
        descriptor = Encoding.UTF8.GetBytes(Json.Serialize(bad));
        Reject(()=>UpdateHost.PrepareSetup(root,bundled,legacy,pinned,Console.WriteLine,out effective), "unsigned repair refused");
        descriptor = index;
        source = (byte[])zip.Clone();
        source[10] ^= 1;
        Reject(()=>UpdateHost.PrepareSetup(root,bundled,legacy,pinned,Console.WriteLine,out effective), "corrupt repair download refused");
        Check(File.ReadAllBytes(file).SequenceEqual(content["manifest.json"]), "repair failures preserve installed version");
        source = zip;
        Check(UpdateHost.PrepareSetup(root,bundled,legacy,pinned,Console.WriteLine,out effective) == "unchanged" && effective == version, "repair refreshes invalid cache from pinned release");
        File.Delete(Path.Combine(target,"popup.html"));
        Check(Directory.Exists(UpdateHost.PrepareSetup(root,bundled,legacy,offline,Console.WriteLine,out effective)) &&
              content.All(p=>File.ReadAllBytes(Path.Combine(target,p.Key)).SequenceEqual(p.Value)), "repair restores missing file and backs up old folder");
        Check(UpdateHost.PrepareSetup(root,zip,version,offline,Console.WriteLine,out effective) == "unchanged", "matching installer is idempotent");
        Reject(()=>ExtensionFiles.Install(root,zip,version,true), "replay protection");
        request.action = "other";
        Reject(()=>run(), "unknown request");
    }
}
