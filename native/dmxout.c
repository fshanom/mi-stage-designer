// dmxout: manda um universo DMX512 pela Enttec Open DMX (ou clone FTDI) no macOS.
//
// A Open DMX não tem processador: é só um conversor USB-serial (FTDI). Quem
// monta o sinal DMX é o computador, quadro a quadro:
//   BREAK (linha em zero ≥ 88 µs) → MAB (≥ 8 µs) → start code 0 → 512 canais,
//   a 250000 baud, 8 bits, sem paridade, 2 stop bits.
// O driver FTDI da Apple aparece como /dev/cu.usbserial-XXXXXXXX.
//
// Uso:   dmxout /dev/cu.usbserial-XXXX [--quebra-baud]
// Stdin: quadros de 512 bytes (canal 1 primeiro). Sempre vale o último recebido.
// Stdout: "pronto" quando a porta abriu. Stderr: o erro, se der.
// Fechou o stdin: manda tudo apagado e sai.
//
// --quebra-baud: outro jeito de fazer o BREAK (baixa a velocidade e manda um
// byte zero). Serve pra clones em que o ioctl de break não funciona.
//
// Compilar: clang -O2 native/dmxout.c -o native/dmxout -lpthread

#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>
#include <IOKit/serial/ioss.h>

#define CANAIS 512
#define PERIODO_US 25000 // ~40 quadros por segundo (um quadro cheio leva ~23 ms no fio)

static unsigned char quadro[CANAIS];
static pthread_mutex_t trava = PTHREAD_MUTEX_INITIALIZER;
static volatile sig_atomic_t rodando = 1;
static int quebraPorBaud = 0;

static void *lerStdin(void *arg) {
  (void)arg;
  unsigned char buf[CANAIS];
  size_t tem = 0;
  for (;;) {
    ssize_t n = read(STDIN_FILENO, buf + tem, CANAIS - tem);
    if (n <= 0) {
      if (n < 0 && errno == EINTR) continue;
      break; // o servidor fechou: hora de sair
    }
    tem += (size_t)n;
    if (tem == CANAIS) {
      pthread_mutex_lock(&trava);
      memcpy(quadro, buf, CANAIS);
      pthread_mutex_unlock(&trava);
      tem = 0;
    }
  }
  rodando = 0;
  return NULL;
}

static void parar(int sig) {
  (void)sig;
  rodando = 0;
}

static long agoraUs(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return t.tv_sec * 1000000L + t.tv_nsec / 1000L;
}

static int velocidade(int fd, speed_t v) {
  return ioctl(fd, IOSSIOSPEED, &v);
}

static int escreverTudo(int fd, const unsigned char *p, size_t n) {
  while (n > 0) {
    ssize_t w = write(fd, p, n);
    if (w < 0) {
      if (errno == EINTR || errno == EAGAIN) continue;
      return -1;
    }
    p += w;
    n -= (size_t)w;
  }
  return 0;
}

static int mandarQuadro(int fd, const unsigned char *dados) {
  static unsigned char pacote[CANAIS + 1];
  pacote[0] = 0; // start code
  memcpy(pacote + 1, dados, CANAIS);

  if (quebraPorBaud) {
    // A 76800 baud, um byte 0 deixa a linha em zero por 9 bits ≈ 117 µs (o BREAK),
    // e os 2 stop bits viram o MAB (≈ 26 µs).
    static const unsigned char zero = 0;
    if (velocidade(fd, 76800) < 0) return -1;
    if (escreverTudo(fd, &zero, 1) < 0) return -1;
    tcdrain(fd);
    if (velocidade(fd, 250000) < 0) return -1;
  } else {
    if (ioctl(fd, TIOCSBRK) < 0) return -1;
    usleep(110);
    if (ioctl(fd, TIOCCBRK) < 0) return -1;
    usleep(16);
  }
  if (escreverTudo(fd, pacote, sizeof pacote) < 0) return -1;
  tcdrain(fd); // espera sair tudo antes do próximo BREAK
  return 0;
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "uso: dmxout /dev/cu.usbserial-XXXX [--quebra-baud]\n");
    return 64;
  }
  for (int i = 2; i < argc; i++) {
    if (strcmp(argv[i], "--quebra-baud") == 0) quebraPorBaud = 1;
  }

  signal(SIGPIPE, SIG_IGN);
  signal(SIGTERM, parar);
  signal(SIGINT, parar);

  int fd = open(argv[1], O_RDWR | O_NOCTTY | O_NONBLOCK);
  if (fd < 0) {
    fprintf(stderr, "não abriu %s: %s\n", argv[1], strerror(errno));
    return 1;
  }
  // Daqui pra frente, escrita bloqueante (o tcdrain marca o ritmo)
  fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) & ~O_NONBLOCK);
  ioctl(fd, TIOCEXCL); // ninguém mais abre a porta enquanto a luz roda

  struct termios t;
  if (tcgetattr(fd, &t) < 0) {
    fprintf(stderr, "isso não parece uma porta serial (%s)\n", strerror(errno));
    return 1;
  }
  cfmakeraw(&t);
  t.c_cflag |= (CLOCAL | CREAD | CS8 | CSTOPB);
  t.c_cflag &= ~(PARENB | CRTSCTS);
  cfsetspeed(&t, B9600); // o termios não conhece 250000; a velocidade real vem logo abaixo
  if (tcsetattr(fd, TCSANOW, &t) < 0) {
    fprintf(stderr, "não configurou a porta: %s\n", strerror(errno));
    return 1;
  }
  if (velocidade(fd, 250000) < 0) {
    fprintf(stderr, "a porta não aceitou 250000 baud: %s\n", strerror(errno));
    return 1;
  }
  tcflush(fd, TCIOFLUSH);

  pthread_t leitor;
  pthread_create(&leitor, NULL, lerStdin, NULL);

  printf("pronto\n");
  fflush(stdout);

  unsigned char local[CANAIS];
  int falhas = 0;
  while (rodando) {
    long inicio = agoraUs();
    pthread_mutex_lock(&trava);
    memcpy(local, quadro, CANAIS);
    pthread_mutex_unlock(&trava);

    if (mandarQuadro(fd, local) < 0) {
      // Cabo puxado ou interface desligada: avisa e sai (o servidor tenta de novo)
      if (++falhas >= 3) {
        fprintf(stderr, "a interface parou de responder: %s\n", strerror(errno));
        close(fd);
        return 2;
      }
    } else {
      falhas = 0;
    }

    long resto = PERIODO_US - (agoraUs() - inicio);
    if (resto > 0) usleep((useconds_t)resto);
  }

  // Saindo: apaga tudo antes de soltar a porta
  memset(local, 0, CANAIS);
  for (int i = 0; i < 3; i++) mandarQuadro(fd, local);
  close(fd);
  return 0;
}
