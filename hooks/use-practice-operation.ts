"use client";

import { useEffect, useState } from "react";
import { PracticeOperationScope } from "@/lib/practice-operation";

export function usePracticeOperation() {
  const [scope] = useState(() => new PracticeOperationScope());
  useEffect(() => {
    scope.activate();
    return () => scope.close();
  }, [scope]);
  return scope;
}
