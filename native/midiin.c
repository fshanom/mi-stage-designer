// midiin: entrada MIDI pelo CoreMIDI, para o motor de luz (que roda no Node e não tem MIDI).
//
// Uso:    midiin --listar            lista as entradas e sai
//         midiin "<nome da entrada>" escuta essa entrada (ex.: "Driver IAC MI Show")
// Stdout (uma linha por evento, campos separados por TAB):
//   fonte  <nome>                 a entrada apareceu e está conectada
//   sumiu  <nome>                 a entrada sumiu (fica esperando ela voltar)
//   m      <us>  <bytes em hex>   um pacote MIDI; <us> é há quanto tempo ele chegou, em µs
//                                 (pelo timestamp do CoreMIDI; o relógio do Node é outro, então
//                                 o Node desconta isso da hora em que leu a linha).
//                                 SysEx grande pode vir em vários pacotes.
// Fechou o stdin: sai.
//
// Compilar: clang -O2 native/midiin.c -o native/midiin -framework CoreMIDI -framework CoreFoundation

#include <CoreFoundation/CoreFoundation.h>
#include <CoreMIDI/CoreMIDI.h>
#include <mach/mach_time.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

static pthread_mutex_t trava = PTHREAD_MUTEX_INITIALIZER;
static mach_timebase_info_data_t base;
static MIDIClientRef cliente;
static MIDIPortRef porta;
static MIDIEndpointRef ligada = 0;
static char alvo[256];

static uint64_t ns(uint64_t t) { return t * base.numer / base.denom; }

static void linha(const char *fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  pthread_mutex_lock(&trava);
  vprintf(fmt, ap);
  fflush(stdout);
  pthread_mutex_unlock(&trava);
  va_end(ap);
}

static void nomeDe(MIDIEndpointRef e, char *buf, size_t n) {
  buf[0] = 0;
  CFStringRef s = NULL;
  // Nome de exibição junta o dispositivo e a porta ("Driver IAC MI Show")
  if (MIDIObjectGetStringProperty(e, kMIDIPropertyDisplayName, &s) != noErr || !s) {
    if (MIDIObjectGetStringProperty(e, kMIDIPropertyName, &s) != noErr || !s) return;
  }
  CFStringGetCString(s, buf, (CFIndex)n, kCFStringEncodingUTF8);
  CFRelease(s);
}

static void conectar(void) {
  ItemCount n = MIDIGetNumberOfSources();
  MIDIEndpointRef achada = 0;
  for (ItemCount i = 0; i < n; i++) {
    MIDIEndpointRef e = MIDIGetSource(i);
    char nome[256];
    nomeDe(e, nome, sizeof nome);
    if (strcmp(nome, alvo) == 0) { achada = e; break; }
  }
  if (achada == ligada) return;
  if (ligada) {
    MIDIPortDisconnectSource(porta, ligada);
    linha("sumiu\t%s\n", alvo);
  }
  ligada = achada;
  if (ligada && MIDIPortConnectSource(porta, ligada, NULL) == noErr) linha("fonte\t%s\n", alvo);
  else ligada = 0;
}

static void mudouSetup(const MIDINotification *msg, void *ref) {
  (void)ref;
  if (msg->messageID == kMIDIMsgSetupChanged) conectar();
}

static void *vigiarStdin(void *arg) {
  (void)arg;
  char buf[256];
  while (read(STDIN_FILENO, buf, sizeof buf) > 0) {}
  exit(0);
}

int main(int argc, char **argv) {
  mach_timebase_info(&base);
  if (MIDIClientCreate(CFSTR("MI Stage Designer"), mudouSetup, NULL, &cliente) != noErr) {
    fprintf(stderr, "Não deu para abrir o CoreMIDI.\n");
    return 1;
  }
  if (argc < 2 || strcmp(argv[1], "--listar") == 0) {
    ItemCount n = MIDIGetNumberOfSources();
    for (ItemCount i = 0; i < n; i++) {
      char nome[256];
      nomeDe(MIDIGetSource(i), nome, sizeof nome);
      printf("entrada\t%s\n", nome);
    }
    return 0;
  }
  snprintf(alvo, sizeof alvo, "%s", argv[1]);

  OSStatus st = MIDIInputPortCreateWithBlock(cliente, CFSTR("entrada"), &porta,
    ^(const MIDIPacketList *lista, void *src) {
      (void)src;
      const MIDIPacket *p = &lista->packet[0];
      char hex[3 * 256 + 1];
      for (UInt32 i = 0; i < lista->numPackets; i++) {
        uint64_t agora = mach_absolute_time();
        long long atraso = p->timeStamp ? ((long long)ns(agora) - (long long)ns(p->timeStamp)) / 1000 : 0;
        // Pacote grande (SysEx) sai em pedaços de 256 bytes na mesma linha de tempo
        for (UInt16 ini = 0; ini < p->length; ini += 256) {
          UInt16 fim = p->length - ini > 256 ? ini + 256 : p->length;
          char *o = hex;
          for (UInt16 k = ini; k < fim; k++) o += sprintf(o, k == ini ? "%02x" : " %02x", p->data[k]);
          linha("m\t%lld\t%s\n", atraso, hex);
        }
        p = MIDIPacketNext(p);
      }
    });
  if (st != noErr) {
    fprintf(stderr, "Não deu para criar a porta MIDI (%d).\n", (int)st);
    return 1;
  }

  conectar();
  if (!ligada) linha("sumiu\t%s\n", alvo);

  pthread_t th;
  pthread_create(&th, NULL, vigiarStdin, NULL);
  CFRunLoopRun(); // as notificações (entrada que aparece/some) chegam por aqui
  return 0;
}
