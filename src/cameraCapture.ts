export async function captureCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('Captura de câmera indisponível', 'NotSupportedError');
  }
  return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
}

export function cameraCaptureMessage(error: unknown) {
  switch (error instanceof Error ? error.name : '') {
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'O navegador não encontrou uma câmera. Se estiver usando uma webcam virtual, inicie-a antes de tentar novamente.';
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'A câmera está bloqueada neste site. Abra as permissões ao lado do endereço, permita a câmera e tente novamente.';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'O navegador encontrou a câmera, mas não conseguiu abri-la. Confira o acesso no sistema e feche outros apps que possam estar usando a câmera.';
    case 'OverconstrainedError':
      return 'O navegador não conseguiu usar a configuração dessa câmera. Reconecte o dispositivo e tente novamente.';
    case 'NotSupportedError':
      return 'A captura de câmera está indisponível neste navegador. Abra o DScreen diretamente em uma aba HTTPS.';
    default:
      return 'O navegador não conseguiu abrir a câmera. Confira se ela aparece nas configurações de vídeo do navegador.';
  }
}
