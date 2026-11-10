import { BASIC_IMPROMPTU_TOPICS } from "@/lib/basic-training";
import { FRAMEWORK_LIBRARY } from "@/lib/frameworks/library";
import styles from "./auth-welcome.module.css";

/** A real question and framework from the local curriculum, never a sample score. */
export function AuthWelcome() {
  const framework = FRAMEWORK_LIBRARY.prep.copy.zh;
  return <>
    <header className={styles.welcome}>
      <p id="product-intro-title" className={styles.title}>把想法<br className={styles.lineBreak} />说清楚。</p>
      <p className={styles.description}>面试、演讲、即兴表达。<br />选一个场景，开口练习，再看看下一次可以怎样说得更好。</p>
    </header>
    <figure className={styles.preview} aria-labelledby="welcome-question">
      <figcaption className={styles.caption}><span>从一道题开始</span><span>即兴表达 · 题目示例</span></figcaption>
      <blockquote id="welcome-question" className={styles.question}>{BASIC_IMPROMPTU_TOPICS[0].text}</blockquote>
      <div className={styles.framework}>
        <p className={styles.frameworkLabel}>用 {framework.name} 理清思路</p>
        <ol className={styles.steps} aria-label="PREP 表达框架">
          {framework.steps.map((step, index) => <li key={`${step.label}-${index}`}><span className={styles.stepLetter} aria-hidden="true">{step.label}</span><span>{step.name.split("｜")[1]}</span></li>)}
        </ol>
      </div>
      <p className={styles.note}>先组织思路，再录音表达。确认回答后，查看针对这次练习的反馈。</p>
    </figure>
  </>;
}
