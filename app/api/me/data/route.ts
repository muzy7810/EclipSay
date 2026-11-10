import { AuthError } from "@/lib/server/auth/cloudbase";
import { authFailure, readAuthJson } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import {
  ACCOUNT_DELETE_CONFIRMATION,
  exportAccountData,
  purgeAccountData,
} from "@/lib/server/data/client";

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  Vary: "Cookie",
};

export async function GET(request: Request) {
  try {
    const exported = await exportAccountData(await currentStoredIdentity(request));
    const date = new Date().toISOString().slice(0, 10);
    return Response.json(exported, {
      headers: {
        ...noStoreHeaders,
        "Content-Disposition": `attachment; filename="eclipsay-data-${date}.json"`,
      },
    });
  } catch (error) {
    return authFailure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const body = await readAuthJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).length !== 1
      || body.confirmation !== ACCOUNT_DELETE_CONFIRMATION) {
      throw new AuthError(400, "ACCOUNT_DATA_CONFIRMATION_REQUIRED", "请完成确认后再清除学习数据。", false);
    }
    return Response.json(
      { data: await purgeAccountData(await currentStoredIdentity(request)) },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    return authFailure(error);
  }
}
