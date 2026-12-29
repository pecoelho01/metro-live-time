import { AssistantSteps } from "@/app/(metro)/[network]/viagem/ui/AssistantSteps";
import { CopyAddress } from "@/app/(metro)/[network]/viagem/ui/CopyAddress";
import type { NetworkConfig } from "@/app/lib/metro/types";
import "@/app/(metro)/[network]/viagem/ui/assistant-guide.css";

const GUIDE_BY_DATA_MODE: Record<NetworkConfig["dataMode"], { questions: string[]; timesNotice: string }> = {
  live: {
    questions: [
      "Estou no Rato e quero ir ao Oceanário. Como vou?",
      "Quando passa o próximo metro no Marquês de Pombal?",
      "Como está a linha Verde?",
    ],
    timesNotice: "Os tempos são reais, ou estimados quando o Metro não os disponibiliza.",
  },
  estimated: {
    questions: [
      "Estou na Trindade e quero ir ao Estádio do Dragão. Como vou?",
      "Quando passa o próximo metro na Casa da Música?",
    ],
    timesNotice: "Os tempos são sempre estimados.",
  },
};

export function AssistantGuide({ network }: { network: NetworkConfig }) {
  const { questions, timesNotice } = GUIDE_BY_DATA_MODE[network.dataMode];

  return (
    <section id="journeyView" className="view active">
      <section className="results visible">
        <div className="section-heading">
          <p className="eyebrow">Viagem</p>
          <h2>Planeia a viagem com a tua IA</h2>
        </div>

        <div className="assistant-guide">
          <p>
            O planeador do site está em manutenção. Entretanto, liga o MetroLiveTime ao ChatGPT ou ao
            Claude e pergunta como chegar.
          </p>
          <p>É gratuito e não precisas de criar conta no MetroLiveTime.</p>

          <section className="assistant-card">
            <h3>1. Copia o endereço</h3>
            <CopyAddress />
          </section>

          <section className="assistant-card">
            <h3>2. Liga o teu assistente</h3>
            <AssistantSteps />
          </section>

          <section className="assistant-card">
            <h3>3. Experimenta perguntar</h3>
            <ul>
              {questions.map((question) => <li key={question}>{question}</li>)}
            </ul>
          </section>

          <section className="assistant-card">
            <h3>Bom saber</h3>
            <p>{timesNotice}</p>
            <p>Os percursos são sugeridos pela IA, que se pode enganar: em caso de dúvida, confirma na estação.</p>
          </section>
        </div>
      </section>
    </section>
  );
}
