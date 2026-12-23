#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <bcrypt.h>
#include <wincrypt.h>
#include <conio.h>
#include <stdio.h>
#include <string.h>
#include <ctype.h>

// Offline diagnostic for a North Vault v1 backup. Never prints the key.
static bool field(const char* json, const char* name, char* out, size_t cap) {
    char needle[64];
    if (snprintf(needle, sizeof(needle), "\"%s\"", name) < 0) return false;
    const char* p = strstr(json, needle);
    if (!p || strstr(p + strlen(needle), needle)) return false;
    p += strlen(needle);
    while (*p && isspace((unsigned char)*p)) ++p;
    if (*p++ != ':') return false;
    while (*p && isspace((unsigned char)*p)) ++p;
    if (*p++ != '"') return false;
    size_t n = 0;
    while (*p && *p != '"') {
        if (*p == '\\' || n + 1 >= cap) return false;
        out[n++] = *p++;
    }
    out[n] = 0;
    return *p == '"';
}
static bool base64(const char* text, unsigned char* out, DWORD expected) {
    DWORD size = expected;
    return CryptStringToBinaryA(text, 0, CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT,
                                out, &size, NULL, NULL) && size == expected;
}
int check_vault(const char* path) {
    FILE* f = fopen(path, "rb");
    if (!f) { puts("Cannot open backup."); return 1; }
    char json[4097] = {};
    size_t n = fread(json, 1, sizeof(json) - 1, f);
    bool too_big = !feof(f);
    fclose(f);
    if (!n || too_big) { puts("Invalid backup size."); return 1; }
    char s[64] = {}, i[64] = {}, c[160] = {}, kdf[64] = {};
    unsigned char salt[16] = {}, iv[12] = {}, cipher[82] = {};
    if (!field(json, "kdf", kdf, sizeof(kdf)) || strcmp(kdf, "PBKDF2-SHA256") ||
        !field(json, "salt", s, sizeof(s)) || !field(json, "iv", i, sizeof(i)) ||
        !field(json, "ciphertext", c, sizeof(c)) || !base64(s, salt, 16) ||
        !base64(i, iv, 12) || !base64(c, cipher, 82)) {
        puts("Invalid backup format."); return 1;
    }
    wchar_t password[256] = {};
    size_t count = 0;
    printf("Backup password (hidden): "); fflush(stdout);
    for (;;) {
        wchar_t ch = (wchar_t)_getwch();
        if (ch == L'\r') break;
        if (ch == L'\b') { if (count) password[--count] = 0; continue; }
        if (count + 1 < sizeof(password) / sizeof(password[0])) password[count++] = ch;
    }
    puts("");
    char utf8[1024] = {};
    int length = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, password, (int)count,
                                     utf8, sizeof(utf8), NULL, NULL);
    SecureZeroMemory(password, sizeof(password));
    if (length <= 0) { SecureZeroMemory(utf8, sizeof(utf8)); puts("Invalid password."); return 1; }
    BCRYPT_ALG_HANDLE hash = NULL, aes = NULL;
    BCRYPT_KEY_HANDLE key = NULL;
    unsigned char derived[32] = {}, plain[66] = {}, tag[16] = {};
    bool ok = BCryptOpenAlgorithmProvider(&hash, BCRYPT_SHA256_ALGORITHM, NULL, BCRYPT_ALG_HANDLE_HMAC_FLAG) >= 0 &&
        BCryptDeriveKeyPBKDF2(hash, (PUCHAR)utf8, length, salt, sizeof(salt), 600000,
                             derived, sizeof(derived), 0) >= 0 &&
        BCryptOpenAlgorithmProvider(&aes, BCRYPT_AES_ALGORITHM, NULL, 0) >= 0 &&
        BCryptSetProperty(aes, BCRYPT_CHAINING_MODE, (PUCHAR)BCRYPT_CHAIN_MODE_GCM,
                          sizeof(BCRYPT_CHAIN_MODE_GCM), 0) >= 0 &&
        BCryptGenerateSymmetricKey(aes, &key, NULL, 0, derived, sizeof(derived), 0) >= 0;
    SecureZeroMemory(utf8, sizeof(utf8));
    SecureZeroMemory(derived, sizeof(derived));
    if (ok) {
        memcpy(tag, cipher + 66, sizeof(tag));
        BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO info;
        BCRYPT_INIT_AUTH_MODE_INFO(info);
        info.pbNonce = iv; info.cbNonce = sizeof(iv);
        info.pbTag = tag; info.cbTag = sizeof(tag);
        ULONG written = 0;
        ok = BCryptDecrypt(key, cipher, 66, &info, NULL, 0, plain, sizeof(plain), &written, 0) >= 0 && written == 66;
        if (ok) {
            ok = plain[0] == '0' && plain[1] == 'x';
            for (int j = 2; j < 66 && ok; ++j) ok = isxdigit(plain[j]) != 0;
        }
    }
    SecureZeroMemory(plain, sizeof(plain));
    if (key) BCryptDestroyKey(key);
    if (aes) BCryptCloseAlgorithmProvider(aes, 0);
    if (hash) BCryptCloseAlgorithmProvider(hash, 0);
    puts(ok ? "Backup verified. Private key was not displayed." : "Verification failed.");
    return ok ? 0 : 1;
}
