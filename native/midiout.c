// midiout: saída MIDI pelo CoreMIDI, para a pedaleira (o Node não tem MIDI). Irmão do midiin.
//
// Uso:    midiout --listar          lista as saídas e sai
//         midiout "<nome da saída>" manda para essa saída (ex.: "SINCO")
// Stdin (uma linha por mensagem):
//   <us>\t<bytes em hex>   manda daqui a <us> microssegundos (0 = já)
//   limpar                 cancela o que ainda não saiu (menos o dos próximos 10 ms)
// Stdout:
//   destino <nome>         a saída apareceu
//   sumiu   <nome>         a saída sumiu (fica esperando ela voltar)
//   perdeu  <hex>          não deu para mandar (sem saída, ou linha errada)
// Fechou o stdin: sai (o que estava agendado não sai).
//
// A fila é daqui, e não do CoreMIDI: o MIDIFlushOutput, que cancelaria as agendadas, entrega um
// FF (System Reset) no destino, e isso poderia reiniciar a pedaleira no meio do show.
//
// Compilar: clang -O2 native/midiout.c -o native/midiout -framework CoreMIDI -framework CoreFoundation

#include <CoreFoundation/CoreFoundation.h>
#include <CoreMIDI/CoreMIDI.h>
#include <mach/mach_time.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

#define ATRASO_MAX 10000000LL // 10 s
#define BYTES_MAX 256
#define FILA_MAX 1024
#define ADIANTADO 10000000ULL // 10 ms, em ns: entrega antes ao CoreMIDI, com a hora marcada, que é mais preciso

typedef struct { uint64_t quando; int n; Byte bytes[BYTES_MAX]; } Mensagem;

static pthread_mutex_t trava = PTHREAD_MUTEX_INITIALIZER; // protege destino, fila e stdout
static pthread_cond_t mudouFila = PTHREAD_COND_INITIALIZER;
static Mensagem fila[FILA_MAX]; // em ordem de hora; na mesma hora, em ordem de chegada
static int naFila = 0;
static mach_timebase_info_data_t base;
static MIDIClientRef cliente;
static MIDIPortRef porta;
static MIDIEndpointRef destino = 0;
static char alvo[256];

static void nomeDe(MIDIEndpointRef e, char *buf, size_t n) {
  buf[0] = 0;
  CFStringRef s = NULL;
  if (MIDIObjectGetStringProperty(e, kMIDIPropertyDisplayName, &s) != noErr || !s) {
    if (MIDIObjectGetStringProperty(e, kMIDIPropertyName, &s) != noErr || !s) return;
  }
  CFStringGetCString(s, buf, (CFIndex)n, kCFStringEncodingUTF8);
  CFRelease(s);
}

static void conectar(int avisarFalta) {
  MIDIEndpointRef achada = 0;
  ItemCount n = MIDIGetNumberOfDestinations();
  for (ItemCount i = 0; i < n; i++) {
    MIDIEndpointRef e = MIDIGetDestination(i);
    char nome[256];
    nomeDe(e, nome, sizeof nome);
    if (strcmp(nome, alvo) == 0) { achada = e; break; }
  }
  pthread_mutex_lock(&trava);
  if (achada != destino || avisarFalta) {
    destino = achada;
    printf("%s\t%s\n", achada ? "destino" : "sumiu", alvo);
    fflush(stdout);
  }
  pthread_mutex_unlock(&trava);
}

static void mudouSetup(const MIDINotification *msg, void *ref) {
  (void)ref;
  if (msg->messageID == kMIDIMsgSetupChanged) conectar(0);
}

// "b0 00 01" → bytes. Devolve quantos, ou 0 se a linha estiver errada.
static int lerHex(const char *s, Byte *out) {
  int n = 0;
  while (*s) {
    while (*s == ' ') s++;
    if (!*s) break;
    char *fim;
    unsigned long v = strtoul(s, &fim, 16);
    if (fim == s || v > 255 || n >= BYTES_MAX) return 0;
    out[n++] = (Byte)v;
    s = fim;
  }
  return n && (out[0] & 0x80) ? n : 0;
}

static void perdeu(const Byte *b, int n) {
  printf("perdeu\t");
  for (int i = 0; i < n; i++) printf(i ? " %02x" : "%02x", b[i]);
  printf("\n");
  fflush(stdout);
}

static int agendar(long long us, const char *hex) {
  Byte bytes[BYTES_MAX];
  int n = lerHex(hex, bytes);
  if (!n || naFila == FILA_MAX) return 0;
  if (us < 0) us = 0;
  if (us > ATRASO_MAX) us = ATRASO_MAX;
  uint64_t quando = mach_absolute_time() + (uint64_t)us * 1000 * base.denom / base.numer;
  int i = naFila;
  while (i > 0 && fila[i - 1].quando > quando) i--;
  memmove(&fila[i + 1], &fila[i], (size_t)(naFila - i) * sizeof *fila);
  fila[i].quando = quando;
  fila[i].n = n;
  memcpy(fila[i].bytes, bytes, (size_t)n);
  naFila++;
  pthread_cond_signal(&mudouFila);
  return 1;
}

static int mandar(const Mensagem *m) {
  if (!destino) return 0;
  Byte buf[sizeof(MIDIPacketList) + BYTES_MAX];
  MIDIPacketList *lista = (MIDIPacketList *)buf;
  MIDIPacket *p = MIDIPacketListInit(lista);
  p = MIDIPacketListAdd(lista, sizeof buf, p, m->quando, (ByteCount)m->n, m->bytes);
  return p && MIDISend(porta, destino, lista) == noErr;
}

// Entrega cada mensagem perto da hora dela
static void *carteiro(void *arg) {
  (void)arg;
  pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);
  pthread_mutex_lock(&trava);
  for (;;) {
    if (!naFila) { pthread_cond_wait(&mudouFila, &trava); continue; }
    uint64_t agora = mach_absolute_time();
    uint64_t ns = fila[0].quando > agora ? (fila[0].quando - agora) * base.numer / base.denom : 0;
    if (ns > ADIANTADO) {
      ns -= ADIANTADO;
      struct timespec falta = { (time_t)(ns / 1000000000), (long)(ns % 1000000000) };
      pthread_cond_timedwait_relative_np(&mudouFila, &trava, &falta);
      continue; // pode ter entrado outra antes, ou a fila ter sido limpa
    }
    if (!mandar(&fila[0])) perdeu(fila[0].bytes, fila[0].n);
    naFila--;
    memmove(&fila[0], &fila[1], (size_t)naFila * sizeof *fila);
  }
  return NULL;
}

static void *lerStdin(void *arg) {
  (void)arg;
  char l[1200];
  while (fgets(l, sizeof l, stdin)) {
    l[strcspn(l, "\r\n")] = 0;
    pthread_mutex_lock(&trava);
    if (strcmp(l, "limpar") == 0) naFila = 0;
    else {
      char *tab = strchr(l, '\t');
      if (!tab || !agendar(strtoll(l, NULL, 10), tab + 1)) {
        printf("perdeu\t%s\n", tab ? tab + 1 : l);
        fflush(stdout);
      }
    }
    pthread_mutex_unlock(&trava);
  }
  // O que já venceu sai antes de fechar
  for (int i = 0; i < 100; i++) {
    pthread_mutex_lock(&trava);
    int vencida = naFila && fila[0].quando <= mach_absolute_time();
    pthread_mutex_unlock(&trava);
    if (!vencida) break;
    usleep(1000);
  }
  exit(0);
}

int main(int argc, char **argv) {
  mach_timebase_info(&base);
  if (MIDIClientCreate(CFSTR("MI Stage Designer saída"), mudouSetup, NULL, &cliente) != noErr) {
    fprintf(stderr, "Não deu para abrir o CoreMIDI.\n");
    return 1;
  }
  if (argc < 2 || strcmp(argv[1], "--listar") == 0) {
    ItemCount n = MIDIGetNumberOfDestinations();
    for (ItemCount i = 0; i < n; i++) {
      char nome[256];
      nomeDe(MIDIGetDestination(i), nome, sizeof nome);
      printf("saida\t%s\n", nome);
    }
    return 0;
  }
  snprintf(alvo, sizeof alvo, "%s", argv[1]);
  OSStatus st = MIDIOutputPortCreate(cliente, CFSTR("saida"), &porta);
  if (st != noErr) {
    fprintf(stderr, "Não deu para criar a saída MIDI (%d).\n", (int)st);
    return 1;
  }
  conectar(1);
  pthread_t leitor, entrega;
  pthread_create(&entrega, NULL, carteiro, NULL);
  pthread_create(&leitor, NULL, lerStdin, NULL);
  CFRunLoopRun(); // as notificações (saída que aparece/some) chegam por aqui
  return 0;
}
