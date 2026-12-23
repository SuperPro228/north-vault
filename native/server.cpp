#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <windows.h>
#include <shellapi.h>
#include <stdio.h>
#include <string.h>
#include "assets.h"

static volatile LONG clients = 0;
int check_vault(const char* path);
static void send_all(SOCKET s, const char* data, size_t size) {
    while (size) {
        int n = send(s, data, (int)(size > 65536 ? 65536 : size), 0);
        if (n <= 0) return;
        data += n;
        size -= n;
    }
}
static void respond(SOCKET s, int status, const char* type, const char* body, size_t length, bool head) {
    char header[1024];
    int n = snprintf(header, sizeof(header),
        "HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %llu\r\n"
        "Connection: close\r\nCache-Control: no-store\r\n"
        "X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n"
        "X-Frame-Options: DENY\r\n\r\n",
        status, status == 200 ? "OK" : status == 404 ? "Not Found" : "Forbidden",
        type, (unsigned long long)length);
    if (n > 0 && n < (int)sizeof(header)) send_all(s, header, (size_t)n);
    if (!head) send_all(s, body, length);
}
static DWORD WINAPI handle_client(void* value) {
    SOCKET s = (SOCKET)(UINT_PTR)value;
    DWORD timeout = 3000;
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, (const char*)&timeout, sizeof(timeout));
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, (const char*)&timeout, sizeof(timeout));
    char request[8192] = {};
    int used = 0;
    while (used < (int)sizeof(request) - 1 && !strstr(request, "\r\n\r\n")) {
        int n = recv(s, request + used, (int)sizeof(request) - 1 - used, 0);
        if (n <= 0) break;
        used += n;
    }
    bool host_ok = false;
    char* line = strstr(request, "\r\n");
    if (line && strstr(request, "\r\n\r\n")) {
        char* p = line + 2;
        while (*p && *p != '\r') {
            char* end = strstr(p, "\r\n");
            if (!end) break;
            *end = 0;
            if (_strnicmp(p, "Host:", 5) == 0) {
                char* h = p + 5;
                while (*h == ' ' || *h == '\t') ++h;
                host_ok = _stricmp(h, "127.0.0.1:8765") == 0 || _stricmp(h, "localhost:8765") == 0;
            }
            p = end + 2;
        }
        *line = 0;
        char method[8] = {}, path[256] = {}, version[16] = {};
        bool parsed = sscanf(request, "%7s %255s %15s", method, path, version) == 3;
        bool head = strcmp(method, "HEAD") == 0;
        if (!host_ok || !parsed || (!head && strcmp(method, "GET") != 0)) {
            respond(s, 403, "text/plain", "Forbidden", 9, false);
        } else if (!strcmp(path, "/") || !strcmp(path, "/index.html")) {
            respond(s, 200, "text/html; charset=utf-8", asset_html, sizeof(asset_html) - 1, head);
        } else if (!strcmp(path, "/app.js")) {
            respond(s, 200, "text/javascript; charset=utf-8", asset_js, sizeof(asset_js) - 1, head);
        } else if (!strcmp(path, "/style.css")) {
            respond(s, 200, "text/css; charset=utf-8", asset_css, sizeof(asset_css) - 1, head);
        } else {
            respond(s, 404, "text/plain", "Not found", 9, head);
        }
    }
    closesocket(s);
    InterlockedDecrement(&clients);
    return 0;
}
int main(int argc, char** argv) {
    if (argc == 3 && !strcmp(argv[1], "--verify-backup")) return check_vault(argv[2]);
    WSADATA data;
    if (WSAStartup(MAKEWORD(2, 2), &data)) return 1;
    SOCKET listener = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (listener == INVALID_SOCKET) { WSACleanup(); return 1; }
    BOOL exclusive = TRUE;
    setsockopt(listener, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, (const char*)&exclusive, sizeof(exclusive));
    sockaddr_in addr = {};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(8765);
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (bind(listener, (sockaddr*)&addr, sizeof(addr)) == SOCKET_ERROR || listen(listener, 16) == SOCKET_ERROR) {
        fprintf(stderr, "Port 8765 unavailable. Close the other North Vault instance and retry.\n");
        closesocket(listener); WSACleanup(); return 1;
    }
    puts("North Vault: http://127.0.0.1:8765/\nKeep this window open. Press Ctrl+C to stop.");
    if (!(argc > 1 && !strcmp(argv[1], "--no-browser")))
        ShellExecuteW(NULL, L"open", L"http://127.0.0.1:8765/", NULL, NULL, SW_SHOWNORMAL);
    for (;;) {
        SOCKET client = accept(listener, NULL, NULL);
        if (client == INVALID_SOCKET) break;
        if (InterlockedIncrement(&clients) > 16) {
            InterlockedDecrement(&clients); closesocket(client); continue;
        }
        HANDLE thread = CreateThread(NULL, 0, handle_client, (void*)(UINT_PTR)client, 0, NULL);
        if (thread) CloseHandle(thread);
        else { InterlockedDecrement(&clients); closesocket(client); }
    }
    closesocket(listener); WSACleanup();
    return 0;
}
