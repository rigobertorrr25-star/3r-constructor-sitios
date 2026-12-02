// Foto de un socio para el panel (solo con sesión de quien maneja ese gimnasio).
import { NextResponse, type NextRequest } from 'next/server';
import { canManageGym, getViewer } from '@/lib/auth';
import { getMemberPhoto } from '@/lib/gym-store';

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string; memberId: string }> }) {
  const viewer = await getViewer();
  const { id, memberId } = await context.params;
  if (!viewer || !canManageGym(viewer, id)) return new NextResponse(null, { status: 404 });
  const photo = await getMemberPhoto(id, memberId);
  const match = photo?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!match) return new NextResponse(null, { status: 404 });
  return new NextResponse(Buffer.from(match[2], 'base64'), {
    headers: { 'content-type': match[1], 'cache-control': 'private, no-cache' },
  });
}
