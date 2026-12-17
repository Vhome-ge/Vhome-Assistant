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
        Reject(()=>ExtensionFiles.Install(root,zip,version,true), "replay protection");
        request.action = "other";
        Reject(()=>run(), "unknown request");
    }
}
