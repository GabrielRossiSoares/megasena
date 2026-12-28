const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");

test("dashboard oferece recuperação e redefinição segura de senha", () => {
  assert.match(html, /id="resetPasswordModal"/);
  assert.match(html, /sb\.auth\.resetPasswordForEmail\(email, \{ redirectTo \}\)/);
  assert.match(html, /event === "PASSWORD_RECOVERY"/);
  assert.match(html, /sb\.auth\.updateUser\(\{ password \}\)/);
  assert.match(html, /autocomplete="new-password"/);
});

test("JavaScript da página compila integralmente", () => {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(inline.length > 0);
  for (const match of inline) new vm.Script(match[1]);
});

function authFunctions() {
  const start = html.indexOf("      function authErrorMessage");
  return html.slice(start, html.indexOf("      async function requestPasswordReset", start));
}

test("login mostra erro de credenciais e não fica aguardando após falha de rede", async () => {
  const elements = {
    authEmail: { value: "teste@example.test", checkValidity: () => true },
    authPass: { value: "fixture-password" },
    authMsg: { style: {}, textContent: "" },
  };
  const context = vm.createContext({
    document: { getElementById: (id) => elements[id] },
    TypeError,
    setAuthUI: () => assert.fail("Falha de login não deve autenticar"),
    sb: { auth: { signInWithPassword: async () => ({ error: { code: "invalid_credentials" } }) } },
  });
  vm.runInContext(authFunctions(), context);
  await vm.runInContext('doAuth("login")', context);
  assert.match(elements.authMsg.textContent, /E-mail ou senha incorretos/);
  context.sb.auth.signInWithPassword = async () => { throw new TypeError("Failed to fetch"); };
  await vm.runInContext('doAuth("login")', context);
  assert.match(elements.authMsg.textContent, /conectar ao serviço/);
  assert.notEqual(elements.authMsg.textContent, "Aguarde...");
  assert.match(vm.runInContext('authErrorMessage({code:"otp_expired"})', context), /link expirou/);
});

test("recuperação é escutada antes da sessão e aparece mesmo se os jogos falharem", async () => {
  const calls = [];
  let listener;
  const session = { user: { id: "fixture-user" } };
  const context = vm.createContext({
    recoveryRequested: false, authLinkError: null, currentUser: null,
    sb: { auth: {
      onAuthStateChange: (callback) => { calls.push("listener"); listener = callback; },
      getSession: async () => { calls.push("session"); listener("PASSWORD_RECOVERY", session); return { data: { session } }; },
    } },
    setAuthUI: () => {},
    showResetPasswordModal: () => calls.push("recovery"),
    reloadUserData: async () => { calls.push("games"); throw new Error("Offline"); },
    showToast: () => {}, setTimeout,
  });
  const start = html.indexOf("      async function initAuth()");
  vm.runInContext(html.slice(start, html.indexOf("      // ── localStorage keys", start)), context);
  await vm.runInContext("initAuth()", context);
  assert.deepEqual(calls.slice(0, 3), ["listener", "session", "recovery"]);
  assert.ok(calls.indexOf("recovery") < calls.indexOf("games"));
});
