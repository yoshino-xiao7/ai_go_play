import assert from "node:assert/strict";
import { test } from "node:test";
import { generationMessages } from "../frontend/src/generationTypes.ts";

test("duplicate errors keep only the styled error, including legacy string errors", () => {
  const text = "无法写入参考音频临时文件。";
  for (const error of [text, { message: text, code: "video_reference_write_denied" }]) {
    assert.deepEqual(generationMessages({ message: text + "\r\n", error }), { message: "", error: text });
  }
});

test("distinct status and diagnostic messages are both preserved", () => {
  const message = "正在核对任务状态。";
  const error = "连接已中断。";
  assert.deepEqual(generationMessages({ message, error: { message: error } }), { message, error });
  assert.deepEqual(generationMessages({ message, error: null }), { message, error: "" });
  assert.deepEqual(generationMessages({ message: null, error }), { message: "", error });
  assert.deepEqual(generationMessages(undefined), { message: "", error: "" });
});
