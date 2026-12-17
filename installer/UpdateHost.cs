// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace AssistantSetup {
    internal sealed class Request {
        public string action { get; set; }
        public string installed { get; set; }
        public string version { get; set; }
    }
    internal sealed class Release {
        public string version { get; set; }
        public string sha256 { get; set; }
        public string signature { get; set; }
    }

    internal static class UpdateHost {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8192 };
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);

        static int Main(string[] args) {
            if (args.Length < 1 || !Regex.IsMatch(args[0], @"^chrome-extension://[a-p]{32}/\z")) return 1;
            object result;
            try {
                var input = new BinaryReader(Console.OpenStandardInput());
                int size = input.ReadInt32();
                if (size <= 0 || size > 1024) return 1;
                var data = input.ReadBytes(size);
                if (data.Length != size) return 1;
                var request = Json.Deserialize<Request>(Utf8.GetString(data));
#if ISOLATED_UPDATE_TEST
                string root = AppDomain.CurrentDomain.BaseDirectory;
#else
                string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Assistant");
#endif
                result = Run(root, request, Download, Channel.Repository, Channel.PublicKey);
            } catch (InvalidDataException ex) {
                result = new { state = ex.Message == "Manifest change: run Setup." ? "setup" : "error" };
            } catch (Exception) { result = new { state = "error" }; }
            var bytes = Utf8.GetBytes(Json.Serialize(result));
            using (var output = new BinaryWriter(Console.OpenStandardOutput())) {
                output.Write(bytes.Length);
                output.Write(bytes);
            }
            return 0;
        }

        static Version Parse(string value) {
            if (!Regex.IsMatch(value ?? "", @"^(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){2}\z"))
                throw new InvalidDataException("Invalid release version.");
            var v = new Version(value);
            if (v.Major > 65535 || v.Minor > 65535 || v.Build > 65535) throw new InvalidDataException();
            return v;
        }

        internal static object Run(string root, Request request, Func<string,int,byte[]> get, string repo, string publicKey) {
            if (request.action != "check" && request.action != "apply") throw new InvalidDataException();
            var manifest = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(Path.Combine(root,"extension","manifest.json")));
            var disk = Parse(Convert.ToString(manifest["version"]));
            if (Convert.ToString(manifest["name"]) != ExtensionFiles.Prefix + disk) throw new InvalidDataException("Wrong application.");
            var current = Parse(request.installed);
            if (disk > current) return new { state = "reload", version = disk.ToString() };
            if (disk < current) throw new InvalidDataException("Installation mismatch.");
            string releases = "https://github.com/" + repo + "/releases/";
            var release = Json.Deserialize<Release>(Utf8.GetString(get(releases + "latest/download/assistant.json", 8192)));
            var offered = Parse(release.version);
            if (!Regex.IsMatch(release.sha256 ?? "", @"^[0-9a-f]{64}\z")) throw new InvalidDataException();
            var signed = Utf8.GetBytes("assistant-v1\n" + repo + "\n" + release.version + "\n" + release.sha256);
            using (var rsa = new RSACryptoServiceProvider(new CspParameters(24))) {
                rsa.PersistKeyInCsp = false;
                rsa.ImportCspBlob(Convert.FromBase64String(publicKey));
                if (!rsa.PublicOnly || rsa.KeySize < 3072 || !rsa.VerifyData(signed, "SHA256", Convert.FromBase64String(release.signature)))
                    throw new InvalidDataException("Release signature failed.");
            }
            if (offered <= disk) return new { state = "current" };
            if (request.action == "check") return new { state = "available", version = release.version };
            if (request.version != release.version) throw new InvalidDataException("Release changed between checks.");
            var payload = get(releases + "download/v" + release.version + "/" + ExtensionFiles.Prefix + release.version + ".zip", 16777216);
            using (var sha = SHA256.Create()) {
                var actual = BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "").ToLowerInvariant();
                if (release.sha256 != actual) throw new InvalidDataException("Archive hash failed.");
            }
            ExtensionFiles.Install(root, payload, release.version, true);
            return new { state = "reload", version = release.version };
        }

        static byte[] Download(string url, int limit) {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            var uri = new Uri(url);
            for (int i = 0; i < 5; i++) {
                if (uri.Scheme != "https" || !uri.IsDefaultPort || uri.UserInfo.Length != 0 ||
                    (uri.Host != "github.com" && uri.Host != "release-assets.githubusercontent.com" && uri.Host != "objects.githubusercontent.com"))
                    throw new InvalidDataException("Unexpected release destination.");
                var req = (HttpWebRequest)WebRequest.Create(uri);
                req.UserAgent = "AssistantUpdater/1";
                req.AllowAutoRedirect = false;
                req.Timeout = req.ReadWriteTimeout = 12000;
                using (var res = (HttpWebResponse)req.GetResponse()) {
                    if ((int)res.StatusCode >= 300 && (int)res.StatusCode < 400) {
                        uri = new Uri(uri, res.Headers["Location"]);
                        continue;
                    }
                    if (res.StatusCode != HttpStatusCode.OK || res.ContentLength > limit) throw new InvalidDataException();
                    using (var stream = res.GetResponseStream())
                    using (var memory = new MemoryStream()) {
                        ExtensionFiles.CopyBounded(stream, memory, limit);
                        return memory.ToArray();
                    }
                }
            }
            throw new InvalidDataException("Too many redirects.");
        }
    }
}
