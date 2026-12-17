// Rebuilds DeskLite.exe from DeskLite.exe.b64.txt and checks its SHA-256.
using System; using System.IO; using System.Security.Cryptography; using System.Text;
static class P {
  static int Main() {
    const string want = "5bea6d8dca579274bb1d458ce677cf8bfc9af0d50e29fed7a7fa45d11e27b8e8";
    string txt = File.ReadAllText("DeskLite.exe.b64.txt");
    StringBuilder sb = new StringBuilder(txt.Length);
    foreach (char c in txt) if (!char.IsWhiteSpace(c)) sb.Append(c);
    byte[] b = Convert.FromBase64String(sb.ToString());
    string got; using (SHA256 s = SHA256.Create()) got = BitConverter.ToString(s.ComputeHash(b)).Replace("-", "").ToLowerInvariant();
    if (got != want) { Console.WriteLine("CHECK FAILED: the text file is incomplete or changed. Nothing written."); return 1; }
    File.WriteAllBytes("DeskLite.exe", b);
    Console.WriteLine("OK: DeskLite.exe written and verified (" + b.Length + " bytes).");
    return 0;
  }
}
