import type { EVM, XyzwSession } from ".";
import { isInCurrentWeek, sleep } from "@/utils/base";
import { gameLogger } from "@/utils/logger";
import { findAnswer } from "@/utils/studyQuestionsFromJSON";

export const StudyPlugin = ({ onSome, $emit }: EVM) => {
  onSome(
    ["study", "studyresp", "study_startgame", "study_startgameresp"],
    async (data: XyzwSession) => {
      gameLogger.verbose(`收到学习答题事件: ${data.tokenId}`, data);
      const { body, gameData, client } = data;
      if (!body) {
        return;
      }

      gameLogger.info("开始处理学习答题响应");
      // 获取题目列表和学习ID
      const questionList = body.questionList;
      const studyId = body.role?.study?.id;

      if (!questionList || !Array.isArray(questionList)) {
        gameLogger.error("未找到题目列表");
        return;
      }

      if (!studyId) {
        gameLogger.error("未找到学习ID");
        return;
      }
      gameLogger.info(`找到 ${questionList.length} 道题目，学习ID: ${studyId}`);
      // 更新答题状态
      gameData.value.studyStatus = {
        isAnswering: true,
        questionCount: questionList.length,
        answeredCount: 0,
        status: "answering",
        timestamp: Date.now(),
      };
      try {
        // 遍历题目并回答
        for (let i = 0; i < questionList.length; i++) {
          const question = questionList[i];
          const questionText = question.question;
          const questionId = question.id;

          gameLogger.debug(
            `题目 ${i + 1}: ${questionText.substring(0, 20)}...`,
          );

          // 查找答案（异步）
          const answer = await findAnswer(questionText);

          if (answer === null) {
            gameLogger.warn(
              `题库未找到匹配答案，已停止答题: ${questionText.slice(0, 80)}`,
            );
            gameData.value.studyStatus.status = "incomplete";
            gameData.value.studyStatus.isAnswering = false;
            gameData.value.studyStatus.error = "题库未找到当前题目的匹配答案";
            return;
          }
          gameLogger.debug(`找到答案: ${answer}`);

          // 发送答案
          try {
            await client?.sendWithPromise(
              "study_answer",
              {
                id: studyId,
                option: [answer],
                questionId: [questionId],
              },
              5000,
            );
            gameLogger.verbose(`已提交题目 ${i + 1} 的答案: ${answer}`);
          } catch (error) {
            gameLogger.error(`提交答案失败 (题目 ${i + 1}):`, error);
            gameData.value.studyStatus.status = "incomplete";
            gameData.value.studyStatus.isAnswering = false;
            gameData.value.studyStatus.error =
              error instanceof Error ? error.message : String(error);
            return;
          }

          // 更新已回答题目数量
          gameData.value.studyStatus.answeredCount = i + 1;

          // 添加短暂延迟，避免请求过快
          if (i < questionList.length - 1) {
            await sleep(300);
          }
        }
        // 延迟1500ms后领取奖励
        await sleep(1500);
        $emit.emit("I-study-week-forward", data);
      } catch (error) {
        gameLogger.error("处理学习答题响应失败:", error);
      }
    },
  );
  //
  onSome(["I-study"], (data: XyzwSession) => {
    const { body, gameData } = data;
    const maxCorrectNum = body.role.study.maxCorrectNum;
    const beginTime = body.role.study.beginTime;
    const isStudyCompleted =
      maxCorrectNum >= 10 && isInCurrentWeek(beginTime * 1000);

    // 更新答题完成状态
    if (!gameData.value.studyStatus) {
      gameData.value.studyStatus = {};
    }
    gameData.value.studyStatus.thisWeek = isStudyCompleted;
    gameData.value.studyStatus.isCompleted = isStudyCompleted;
    gameData.value.studyStatus.maxCorrectNum = maxCorrectNum;
    if (isStudyCompleted) {
      gameData.value.studyStatus.isAnswering = false;
      gameData.value.studyStatus.status = "completed";
    } else if (
      ["claiming_rewards", "verifying"].includes(
        gameData.value.studyStatus.status,
      )
    ) {
      gameData.value.studyStatus.isAnswering = false;
      gameData.value.studyStatus.status = "incomplete";
    }

    gameLogger.info(
      `答题状态更新: maxCorrectNum=${maxCorrectNum}, 完成状态=${isStudyCompleted}`,
    );
  });
  //
  onSome(["I-study-week-forward"], async (data: XyzwSession) => {
    gameLogger.info("开始领取答题奖励");
    const { gameData, client } = data;
    // 更新状态为正在领取奖励
    gameData.value.studyStatus.status = "claiming_rewards";
    // 领取所有等级的奖励 (1-10)
    for (let rewardId = 1; rewardId <= 10; rewardId++) {
      try {
        client?.send("study_claimreward", {
          rewardId,
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
        gameLogger.verbose(`已发送奖励领取请求: rewardId=${rewardId}`);
      } catch (error) {
        gameLogger.error(`发送奖励领取请求失败 (rewardId=${rewardId}):`, error);
      }
    }

    gameLogger.info("一键答题完成！已尝试领取所有奖励");

    // 奖励请求发送后重新读取角色状态，以 maxCorrectNum 为最终完成依据。
    gameData.value.studyStatus.status = "verifying";
    await new Promise((resolve) => setTimeout(resolve, 1000));
    try {
      await client?.debounceSend("role_getroleinfo", {});
      gameLogger.debug("已请求更新角色信息");
    } catch (error) {
      gameLogger.error("请求角色信息更新失败:", error);
      gameData.value.studyStatus.status = "incomplete";
      gameData.value.studyStatus.isAnswering = false;
      gameData.value.studyStatus.error =
        error instanceof Error ? error.message : String(error);
    }
  });
};
