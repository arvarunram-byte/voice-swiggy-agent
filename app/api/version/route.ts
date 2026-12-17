import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    version: 'kv-blobs-fallback-1',
    hosted: process.env.NETLIFY === 'true' || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME),
    cwd: process.cwd(),
  });
}
