// pedaleira-falsa: só para teste. Cria uma saída MIDI virtual no Mac e mostra o que chega nela.
// Não vai no app.
//
// Uso:    pedaleira-falsa "<nome>"
// Stdout: pronta                    a saída existe
//         m <us> <bytes em hex>     chegou na hora <us> (relógio do Mac, em µs)
// Fechou o stdin: a saída some e o programa sai.
//
// Compilar: clang -O2 native/pedaleira-falsa.c -o native/pedaleira-falsa -framework CoreMIDI -framework CoreFoundation

#include <CoreFoundation/CoreFoundation.h>
#include <CoreMIDI/CoreMIDI.h>
#include <stdio.h>
#include <time.h>
#include <unistd.h>

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

int main(int argc, char **argv) {
  if (argc < 2) return 1;
  MIDIClientRef cliente;
  MIDIEndpointRef dest;
  CFStringRef nome = CFStringCreateWithCString(NULL, argv[1], kCFStringEncodingUTF8);
  if (MIDIClientCreate(CFSTR("pedaleira falsa"), NULL, NULL, &cliente) != noErr) return 1;
  OSStatus st = MIDIDestinationCreateWithBlock(cliente, nome, &dest, ^(const MIDIPacketList *lista, void *src) {
    (void)src;
    const MIDIPacket *p = &lista->packet[0];
    unsigned long long us = clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1000;
    for (UInt32 i = 0; i < lista->numPackets; i++) {
      // O CoreMIDI pode juntar várias mensagens num pacote: uma linha para cada
      for (UInt16 k = 0; k < p->length; k++) {
        if (k == 0) printf("m\t%llu\t%02x", us, p->data[k]);
        else if (p->data[k] & 0x80) printf("\nm\t%llu\t%02x", us, p->data[k]);
        else printf(" %02x", p->data[k]);
      }
      printf("\n");
      p = MIDIPacketNext(p);
    }
    fflush(stdout);
  });
  if (st != noErr) { fprintf(stderr, "Não deu para criar a pedaleira falsa (%d).\n", (int)st); return 1; }
  printf("pronta\n");
  fflush(stdout);
  char buf[64];
  while (read(STDIN_FILENO, buf, sizeof buf) > 0) {}
  MIDIEndpointDispose(dest);
  MIDIClientDispose(cliente);
  return 0;
}
