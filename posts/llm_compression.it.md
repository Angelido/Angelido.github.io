In un [precedente articolo](/posts/entropy-and-compression) abbiamo introdotto alcuni concetti chiave, come l'entropia di Shannon e la definizione formale di compressione lossless, e abbiamo passato in rassegna i tre grandi paradigmi a cui appartengono i compressori general-purpose, accennando infine all'esistenza dei compressori neurali. In questo articolo vediamo nel dettaglio come funzionano i compressori lossless che usano modelli di linguaggio neurali all'interno della loro pipeline. Ci concentreremo in particolare sul caso in cui il modello neurale è un *Large Language Model* (LLM), perché sono questi i modelli più usati nello stato dell'arte di quest'area di ricerca; i concetti che presenteremo, però, si applicano a quasi tutti i modelli neurali autoregressivi e, con i dovuti aggiustamenti, a qualunque modello neurale di linguaggio.

Prima di iniziare è doveroso chiarire un punto: per quanto i compressori che presentiamo possano, con i dovuti accorgimenti, comprimere qualunque tipo di dato, sono stati studiati soprattutto per i file testuali, cioè per lo stesso tipo di dati su cui i modelli di linguaggio vengono addestrati e su cui danno quindi i risultati migliori. Per questo motivo, nel resto dell'articolo supporremo che i file da comprimere siano testuali.

---

## I Large Language Model

Un *Large Language Model* è una rete neurale, con un numero di parametri che va da qualche centinaio di milioni a centinaia di miliardi, addestrata su enormi quantità di testo per svolgere un compito molto semplice da enunciare: dato un frammento di testo, prevedere come prosegue. Il testo non viene elaborato carattere per carattere, ma viene prima spezzato in *token*, cioè unità che possono essere parole intere, porzioni di parola o singoli caratteri, scelte da un vocabolario fisso di qualche decina di migliaia di elementi e costruito con algoritmi come il *Byte Pair Encoding* [@sennrich2016]. Dal punto di vista del modello, quindi, un testo è una sequenza di simboli su un alfabeto finito: proprio il tipo di oggetto su cui lavorano i compressori.

L'idea di usare reti neurali per modellare sequenze è molto più vecchia degli LLM. Le *Recurrent Neural Network* (RNN) [@elman1990] leggono la sequenza un simbolo alla volta, aggiornando a ogni passo uno stato interno che riassume tutto ciò che hanno visto fino a quel momento. In pratica, però, le RNN faticano a conservare informazioni per molti passi, perché il segnale usato durante l'addestramento tende a svanire man mano che si propaga all'indietro nella sequenza. Le *Long Short-Term Memory* (LSTM) [@hochreiter1997] hanno attenuato questo problema introducendo dei meccanismi di *gate*, che decidono quali informazioni conservare nello stato e quali dimenticare, e sono state per anni l'architettura di riferimento per modellare il linguaggio. Restava però un limite strutturale: l'elaborazione è intrinsecamente sequenziale, e tutta la storia passata deve essere compressa in uno stato di dimensione fissa.

La svolta è arrivata con il meccanismo di *attention*, introdotto inizialmente per affiancare le reti ricorrenti nella traduzione automatica [@bahdanau2015]: invece di affidarsi solo allo stato interno, il modello può, a ogni passo, "guardare" direttamente tutte le posizioni precedenti e pesarle in base alla loro rilevanza. Il *Transformer* [@vaswani2017] ha poi portato l'idea alle estreme conseguenze, eliminando del tutto la ricorrenza e costruendo l'intera architettura attorno all'attention. Questo ha due conseguenze fondamentali: ogni posizione ha accesso diretto a tutto il contesto precedente, senza passare per un collo di bottiglia, e l'addestramento su una sequenza può essere parallelizzato su tutte le posizioni contemporaneamente. È soprattutto la seconda proprietà ad aver reso possibile addestrare modelli sempre più grandi su quantità di testo sempre maggiori [@radford2019][@brown2020], dando origine agli LLM che conosciamo oggi.

:::figure[assets/img/llm_next_token.svg]
**Figura 1.** Come un LLM passa da un contesto a una distribuzione di probabilità sul token successivo. I token del contesto vengono trasformati in vettori (*embedding*) e attraversano una pila di blocchi Transformer, ciascuno composto da un livello di self-attention e da una rete feed-forward. I punteggi grezzi (*logit*) prodotti nell'ultima posizione passano per una softmax e diventano una distribuzione di probabilità sull'intero vocabolario. Il token scelto viene aggiunto al contesto e il processo si ripete.
:::

Il funzionamento di un LLM autoregressivo, schematizzato nella Figura 1, si può riassumere così. I token del contesto vengono convertiti in vettori numerici (*embedding*), arricchiti con un'informazione sulla loro posizione nella sequenza, e attraversano una pila di blocchi identici. In ciascun blocco, un livello di *self-attention* permette a ogni posizione di raccogliere informazioni dalle posizioni precedenti, mentre una rete *feed-forward* elabora ogni posizione separatamente. Una *maschera causale* impedisce a ogni posizione di guardare quelle successive: la predizione del token in posizione \(t\) dipende solo dai token che lo precedono. All'uscita dell'ultimo blocco, il vettore associato all'ultima posizione viene trasformato in un vettore di punteggi, i *logit*, uno per ogni token del vocabolario, che una funzione *softmax* converte in una distribuzione di probabilità sul token successivo. Per generare testo, si sceglie un token da questa distribuzione (il più probabile, oppure uno campionato), lo si aggiunge al contesto e si ripete.

Il modello viene addestrato proprio su questo compito: su enormi corpora di testo, i suoi parametri vengono aggiustati in modo da assegnare probabilità sempre più alta al token che effettivamente segue ogni contesto. Come vedremo tra poco, è esattamente questo che rende gli LLM degli strumenti naturali per la compressione.

## Dalla predizione alla compressione

I compressori general-purpose sfruttano la ridondanza statistica di blocchi di simboli, ma non catturano esplicitamente le regolarità linguistiche del testo, perdendo così potenziali margini di compressione. Gregory Chaitin ha riassunto il legame tra le due cose in uno slogan [@chaitin2006].

:::principle[Comprimere è comprendere]
Per comprimere bene dei dati bisogna catturarne la struttura: quanto meglio un modello comprende le dipendenze tra i simboli di una sequenza, tanto meno bit servono per descriverla.
:::

Catturare la struttura dei dati richiede quindi un modello capace di apprendere le dipendenze, anche complesse, che possono esistere tra i loro simboli. Un modo di sfruttare un modello del genere è la compressione *predittiva*, già incontrata parlando dei [compressori statistici](/posts/entropy-and-compression), in cui il modello stima la probabilità del simbolo successivo dato un contesto precedente. Il modello svolge quindi il compito di *predizione del simbolo successivo*, che formalizziamo come segue.

:::definition[Predizione del simbolo successivo]
Sia \(s_1 \dots s_{t-1}\) una sequenza di simboli su un alfabeto finito \(\Sigma\), e sia \(W_{t,k} = s_{t-k} \dots s_{t-1}\) la sequenza dei suoi ultimi \(k\) simboli, cioè il contesto corrente di lunghezza \(k\). Un modello svolge la *predizione del simbolo successivo* se, dato il contesto \(W_{t,k}\), produce una distribuzione di probabilità \(p(\cdot \mid W_{t,k})\) su \(\Sigma\) per il simbolo successivo \(s_t\).
:::

Durante la compressione l'intera sequenza \(S = s_1 \dots s_n\) è a disposizione del codificatore, mentre il modello stima la probabilità di ogni simbolo a partire dal contesto che lo precede. L'idea chiave è che più alta è la probabilità assegnata al simbolo vero, meno bit servono per codificarlo: è la stessa *golden rule* vista nell'[articolo sull'entropia](/posts/entropy-and-compression), applicata simbolo per simbolo.

I modelli di linguaggio neurali moderni, e gli LLM in particolare, sono naturalmente adatti a questo compito. Un LLM autoregressivo definisce una distribuzione di probabilità congiunta sulle sequenze tramite la regola della catena:

\[
p_\theta(S) = \prod_{t=1}^{n} p_\theta(s_t \mid s_1 \ldots s_{t-1}),
\]

dove \(\theta\) indica i parametri del modello, e viene tipicamente addestrato minimizzando la log-verosimiglianza negativa dei dati di addestramento:

\[
\begin{equation}
\mathcal{L}(\theta) = -\sum_{t=1}^{n} \log_2 p_\theta(s_t \mid s_1 \ldots s_{t-1}).
\end{equation}
\]

Questo obiettivo spinge direttamente il modello ad assegnare probabilità alta al vero simbolo successivo, il che rende gli LLM autoregressivi un'istanza naturale di predittori del simbolo successivo nel senso della Definizione 1. Inoltre, a differenza dei predittori classici come PPM e le sue varianti [@cleary1984][@shkarin2002], che si basano principalmente sulla corrispondenza esatta con contesti già osservati, gli LLM apprendono rappresentazioni del contesto tramite l'attention [@vaswani2017] e l'addestramento su larga scala. Questo permette loro di catturare dipendenze lessicali, sintattiche e a lungo raggio molto complesse.

Un modello predittivo, da solo, non basta però a ottenere una buona compressione: le sue stime di probabilità devono essere accoppiate a uno schema di codifica, o di trasformazione, adeguato.

## Pipeline di compressione basate su LLM

Allo stato attuale, i compressori basati su LLM si possono dividere in due grandi famiglie di pipeline, che differiscono nel modo in cui le predizioni del modello vengono sfruttate dalla fase di codifica.

### La pipeline statistica

Questa pipeline segue il paradigma statistico, e divide quindi la compressione in una fase di *modeling* e una fase di *coding*. Nella fase di modeling, un LLM svolge la predizione del simbolo successivo della Definizione 1.

Sia \(S = s_1 \ldots s_n\) la sequenza da comprimere. Poiché un LLM non può essere interrogato su un input vuoto, a \(S\) viene anteposto uno speciale simbolo di inizio sequenza \(\tilde{s}_0\): non porta alcuna informazione, ma fornisce un contesto iniziale per la prima predizione. Il contesto di \(s_t\) è quindi l'intero prefisso \(W_{t,t} = \tilde{s}_0 s_1 \ldots s_{t-1}\), e la predizione si formalizza come segue.

:::definition[Predizione basata su LLM]
Dato un contesto \(W_{t,t}\) di lunghezza \(t\), un LLM \(\mathcal{M}_\theta\) svolge la *predizione basata su LLM* prendendo in input \(W_{t,t}\) e producendo un vettore di \(|\Sigma|\) logit \(\mathbf{z}_t \in \mathbb{R}^{|\Sigma|}\), uno per ogni simbolo di \(\Sigma\). La funzione softmax converte poi questi logit in una distribuzione di probabilità sul simbolo successivo:

\[
\begin{equation}
p_\theta(a_i \mid W_{t,t}) = \frac{e^{\mathbf{z}_t[i]}}{\sum_{j=0}^{|\Sigma|-1} e^{\mathbf{z}_t[j]}}, \qquad a_i \in \Sigma.
\end{equation}
\]
:::

A ogni passo, la fase di coding usa la distribuzione prodotta dalla fase di modeling per codificare il simbolo corrente. Come nei compressori statistici classici, a questo scopo si usa un codificatore entropico; gli approcci dello stato dell'arte hanno usato prevalentemente l'Arithmetic coding e le sue varianti, già descritti nell'[articolo sull'entropia](/posts/entropy-and-compression). Idealmente, codificare \(s_t\) richiede \(-\log_2 p_\theta(s_t \mid W_{t,t})\) bit: la lunghezza totale del codice coincide quindi con l'obiettivo di addestramento \(\mathcal{L}(\theta)\) dell'Equazione (1) [@deletang2024]. In altre parole, un modello addestrato a prevedere bene è, per costruzione, un modello addestrato a comprimere bene. Dopo la codifica, \(s_t\) viene aggiunto al contesto e diventa disponibile per la predizione successiva, rendendo il processo autoregressivo. La Figura 2 illustra l'intero processo.

:::figure[assets/img/llm_entropy_pipeline.svg]
**Figura 2.** La pipeline statistica basata su LLM. Il testo in input viene preprocessato (tokenizzazione, suddivisione in batch, …) e passato, attraverso una finestra di contesto, a un LLM; i suoi logit attraversano una softmax e diventano una distribuzione di probabilità, da cui la probabilità del vero simbolo successivo viene passata a un codificatore entropico che produce il bitstream compresso. Il simbolo codificato viene poi aggiunto al contesto.
:::

Le migliori pipeline statistiche attuali ottengono rapporti di compressione notevoli, superando nettamente i compressori general-purpose [@valmeekam2023][@mittu2024] e persino `cmix`, un compressore da livello Hutter Prize, con una dimensione compressa inferiore del 60% su documenti tecnici recenti [@chamberland2026]. Lo stesso approccio si è inoltre dimostrato superiore ai compressori standard anche su audio e immagini [@deletang2024][@heurtel2025].

Il prezzo da pagare è il throughput: i tempi di compressione sono più di sei ordini di grandezza superiori a quelli di `gzip` [@valmeekam2023]. L'inferenza del modello è la principale fonte di questo costo, ma non l'unica: il codificatore deve generare ed elaborare sequenzialmente una distribuzione completa a ogni passo e, una volta che l'inferenza viene eseguita in batch, può diventare esso stesso il collo di bottiglia. La variante di *FineZip* basata su Arithmetic coding, per esempio, non beneficiava del batching e richiedeva ancora circa nove giorni per comprimere 10 MB su una singola GPU [@mittu2024]. Lavori recenti si sono quindi concentrati anche sull'efficienza del codificatore, per esempio implementando il range coding direttamente su GPU ed evitando così di trasferire le distribuzioni sulla CPU [@adams2026]. Con questo accorgimento il costo del codificatore torna al di sotto di quello dell'inferenza, pur restando non trascurabile.

### La pipeline symbol ranking

Il throughput limitato della pipeline statistica ha motivato un approccio diverso, che sfrutta ancora la capacità predittiva degli LLM ma evita la lenta fase di codifica entropica. Seguendo il principio del *symbol ranking*, introdotto originariamente da Shannon [@shannon1951] e poi ripreso da Fenwick [@fenwick1997], l'idea non è codificare direttamente le distribuzioni di probabilità predette, ma usarle per trasformare l'input in una sequenza di interi che ci si aspetta sia molto più facile da comprimere. Iniziamo la formalizzazione di questo approccio introducendo la nozione di *rank*.

:::definition[Rank]
Sia \(p(\cdot \mid W_{t,k})\) una distribuzione di probabilità sull'alfabeto \(\Sigma\), condizionata al contesto precedente \(W_{t,k}\) di lunghezza \(k\). Sia \(\Sigma_t = (a_0, \ldots, a_{|\Sigma|-1})\) un ordinamento di \(\Sigma\) tale che 
\[ p(a_0 \mid W_{t,k}) \geq \dots \geq p(a_{|\Sigma|-1} \mid W_{t,k}) \, ,\]
con eventuali parità risolte da una regola deterministica. Il *rank* di un simbolo \(s_t \in \Sigma\), indicato con \(\operatorname{Rank}(s_t \mid W_{t,k})\), è l'unico indice \(i\) tale che \(s_t = a_i\).
:::

Nella sua formulazione originale, Shannon descrisse tre metodi di symbol ranking, che differiscono nel modo in cui i rank vengono rappresentati:

1. il primo metodo emette un rank solo quando il simbolo corrispondente è il più probabile (rank \(0\)), e tratta tutti gli altri simboli come *eccezioni*, codificandoli esplicitamente;
2. il secondo metodo emette sempre il rank del simbolo successivo, qualunque esso sia;
3. il terzo metodo combina i due, rappresentando esplicitamente i rank al di sotto di una *soglia* prefissata e trattando tutti gli altri simboli come eccezioni.

Nello stato dell'arte, gli approcci basati su LLM si sono concentrati tutti sul secondo metodo di Shannon [@valmeekam2023][@mittu2024][@alphazip2024], mentre nel nostro lavoro [@nardone2026] abbiamo introdotto per la prima volta anche le varianti corrispondenti al primo e al terzo metodo. Qui formalizziamo tutte e tre le varianti di Shannon in un'unica pipeline di symbol ranking basata su LLM.

:::definition[Symbol ranking basato su LLM]
Sia \(S = s_1 \ldots s_n\) una sequenza di input, e sia \(\tilde{s}_0\) lo speciale simbolo di inizio sequenza anteposto a \(S\) per inizializzare il contesto di predizione. Sia \(\mathcal{M}_\theta\) un LLM le cui predizioni del simbolo successivo sono definite come nella Definizione 2. Data una soglia \(T \in \mathbb{Z}^+ \cup \{\infty\}\), la trasformazione di *symbol ranking* mappa \(S\) in una coppia \((R, E)\), dove \(R = r_1 \ldots r_n\) è definita da

\[
r_t =
\begin{cases}
\operatorname{Rank}(s_t \mid W_{t,t}) & \text{se } \operatorname{Rank}(s_t \mid W_{t,t}) < T,\\
T & \text{altrimenti},
\end{cases}
\]

ed \(E\) è la sequenza dei simboli \(s_t\) per cui \(r_t = T\), nel loro ordine originale. L'intero \(T\) funge quindi da simbolo di *escape*.
:::

:::observation
I tre metodi introdotti da Shannon corrispondono alle seguenti scelte: \(T = 1\) dà il primo metodo, \(T = \infty\) il secondo, e \(1 < T < \infty\) il terzo. Con \(T = \infty\) nessun simbolo diventa mai un'eccezione, quindi \(E\) è vuota: è l'impostazione adottata da tutti gli approcci di symbol ranking basati su LLM [@valmeekam2023][@mittu2024][@alphazip2024] precedenti al nostro lavoro [@nardone2026].
:::

Poiché la softmax è monotona, i rank si possono calcolare direttamente dai logit, senza dover valutare le distribuzioni di probabilità dell'Equazione (2). Inoltre, poiché il symbol ranking è una *trasformazione* dell'input e non una codifica, la sequenza di rank \(R\) e, quando \(T\) è finita, la sequenza di eccezioni \(E\) devono ancora essere codificate. Gli studi attualmente presenti nello stato dell'arte hanno adottato rappresentazioni semplici, come l'ASCII [@alphazip2024] o una codifica a lunghezza fissa [@nardone2026], oppure non hanno specificato la strategia di codifica usata [@valmeekam2023][@mittu2024]. Per comprimere ulteriormente queste rappresentazioni si aggiunge poi una fase di compressione general-purpose, con compressori sia a dizionario sia block-sorting, come `zstd` e `bzip2`. La Figura 3 illustra il processo complessivo.

:::figure[assets/img/llm_rank_pipeline.svg]
**Figura 3.** La pipeline di symbol ranking basata su LLM, con soglia. Il testo in input viene preprocessato e passato, attraverso una finestra di contesto, a un LLM, che produce un vettore di logit. Il rank del vero simbolo successivo viene confrontato con la soglia \(T\): i rank minori di \(T\) finiscono nella sequenza dei rank, gli altri simboli nella lista delle eccezioni. Entrambe vengono passate a un compressore (codifica dei rank più, opzionalmente, un compressore general-purpose) che produce il bitstream compresso.
:::

Gli studi presenti nello stato dell'arte hanno mostrato che il symbol ranking basato su LLM supera i compressori general-purpose in rapporto di compressione, pur restando meno efficace della pipeline statistica [@valmeekam2023][@mittu2024]. In termini di throughput, invece, è molto più veloce della pipeline statistica, perché i rank si possono calcolare direttamente sulla GPU, trasferendo sulla CPU solo gli interi risultanti. Per esempio, *FineZip* riduce il tempo di compressione di un testo da 10 MB da circa nove giorni a 250 minuti, mentre la dimensione compressa passa dal 7,97% al 12,8% di quella originale [@mittu2024]. Il symbol ranking basato su LLM resta comunque di diversi ordini di grandezza più lento dei compressori general-purpose.

### Garantire la losslessness

Poiché stiamo parlando di compressione lossless, dobbiamo assicurarci che il decodificatore possa ricostruire *esattamente* la sequenza di input \(S\).

:::theorem
Supponiamo che il modello \(\mathcal{M}_\theta\) produca gli stessi logit per contesti identici, e che le parità nella Definizione 3 siano risolte in modo deterministico. Allora sia la pipeline statistica sia la pipeline di symbol ranking basate su LLM sono lossless.
:::

:::proof
La fase finale di codifica è lossless in entrambe le pipeline: l'Arithmetic coding (o una sua variante) ricostruisce la sequenza codificata a patto di disporre delle stesse distribuzioni di probabilità, mentre la decodifica nella pipeline di symbol ranking (compresa l'eventuale decompressione general-purpose) ricostruisce esattamente la coppia \((R, E)\).

Dimostriamo per induzione su \(t\) che ogni simbolo \(s_t\) viene ricostruito correttamente. Il caso base è dato dallo speciale simbolo di inizio sequenza \(\tilde{s}_0\), noto sia al codificatore sia al decodificatore. Supponiamo che il decodificatore abbia ricostruito \(s_1, \ldots, s_{t-1}\). Può allora costruire il contesto \(W_{t,t} = \tilde{s}_0 s_1 \ldots s_{t-1}\), identico a quello usato dal codificatore. Per ipotesi, il modello produce gli stessi logit, e quindi la stessa distribuzione di probabilità e lo stesso ordinamento \(\Sigma_t\) usati dal codificatore. Nella pipeline statistica, il decodificatore usa questa distribuzione per identificare il simbolo corrispondente all'intervallo codificato, ricostruendo così \(s_t\). Nella pipeline di symbol ranking, se \(r_t < T\) il decodificatore ricostruisce \(s_t = a_{r_t}\); altrimenti, ricostruisce \(s_t\) come il prossimo simbolo non ancora letto di \(E\).
:::

L'ipotesi sui logit è la più delicata: richiede un'inferenza deterministica, che non è garantita tra ambienti hardware o software diversi, dove anche piccole discrepanze numeriche possono far divergere il decodificatore dal codificatore [@adler2026]. Tuttavia, poiché la compressione basata su LLM è pensata per grandi archivi, è ragionevole che compressione e decompressione vengano eseguite sullo stesso hardware. Supporremo quindi che entrambe le fasi usino lo stesso modello, la stessa precisione numerica e la stessa procedura di inferenza. Va notato, infine, che la decompressione ha ricevuto finora poca attenzione in letteratura, sebbene il suo costo computazionale possa superare quello della compressione a seconda della modalità di inferenza (si veda la prossima sezione): un ulteriore ostacolo all'adozione pratica di questi compressori.

## Scelte progettuali

Oltre alla scelta della pipeline, i compressori basati su LLM richiedono diverse scelte implementative che influenzano rapporto di compressione e throughput, spesso imponendo un compromesso tra i due.

**Modello.** Modelli più grandi forniscono in generale predizioni migliori, ma sono anche più lenti di modelli più piccoli. Heurtel-Depeiges et al. [@heurtel2025] hanno mostrato che modelli con appena qualche milione di parametri possono superare i compressori general-purpose anche tenendo conto della dimensione del modello stesso.

**Rappresentazione dei dati.** I compressori basati su LLM lavorano a livello di token oppure a livello di byte. Per la compressione di testo la tokenizzazione è la scelta naturale, ed è adottata da quasi tutti gli approcci esistenti. In questo caso, però, bisogna assumere che il tokenizer sia invertibile senza perdita, il che aggiunge un'ulteriore ipotesi al Teorema 1. In alternativa, gli approcci a livello di byte lavorano direttamente sui byte dell'input, senza tokenizzazione [@deletang2024][@heurtel2025]. È una scelta particolarmente interessante perché, usando modelli addestrati su sequenze di byte, permette di comprimere anche dati diversi dal testo, come immagini e audio.

**Finestre di contesto e batching.** Non sempre l'LLM può ricevere l'intero prefisso \(W_{t,t}\): il costo dell'attention cresce con la lunghezza del contesto, e gli LLM supportano solo finestre di contesto finite. Gli approcci dello stato dell'arte affrontano il problema con una finestra *statica* oppure *dinamica*. Con una finestra statica si fissa una dimensione \(w\), e ogni simbolo viene predetto a partire dai suoi \(w\) simboli precedenti \(W_{t,w}\) (o da tutti quelli disponibili, vicino all'inizio della sequenza). Con una finestra dinamica, invece, l'input viene diviso in blocchi (*chunk*) indipendenti di \(c\) simboli, e il contesto viene riportato a \(\tilde{s}_0\) all'inizio di ogni blocco. I blocchi possono così essere elaborati in parallelo come *batch*, sfruttando il parallelismo della GPU e migliorando sensibilmente il throughput, come mostrato in [@mittu2024]. Il prezzo è la perdita delle dipendenze a cavallo tra un blocco e l'altro, e un contesto più povero per i primi simboli di ogni blocco, il che peggiora la compressione. Si ottiene quindi un compromesso tra rapporto di compressione e throughput, analogo a quello dato dalla dimensione dei blocchi nei compressori general-purpose come `bzip2`.

**Fine-tuning.** La maggior parte dei lavori usa modelli preaddestrati senza adattarli ulteriormente ai dati da comprimere, un approccio detto *compressione offline*. Al contrario, la *compressione online* esegue un fine-tuning del modello sui dati di input subito prima di comprimerli, come in [@mittu2024], che usa LoRA [@hu2022]. Anche se l'adattamento ai dati può migliorare le predizioni, il costo del fine-tuning rende la compressione online poco attraente, visto il costo di inferenza già molto alto. Un approccio collegato è la *domain adaptation* usata in [@alphazip2024], in cui il modello viene adattato una sola volta a un corpus di un dominio specifico, e la compressione resta quindi offline.

**Modalità di inferenza.** L'inferenza può essere eseguita in due modi. Il primo è l'*inferenza autoregressiva*, in cui il modello predice un simbolo alla volta e lo aggiunge al contesto prima di calcolare la predizione successiva. Questo approccio usa tipicamente una *KV cache*, che memorizza e riusa le rappresentazioni (chiavi e valori dell'attention) dei token precedenti per ridurre il costo dell'inferenza. Il secondo è il *teacher forcing*, che sfrutta il fatto che in compressione l'intero input è già disponibile: ogni blocco viene elaborato con un singolo passaggio in avanti (*forward pass*) del modello, e la maschera causale impedisce a ogni posizione di vedere i simboli futuri. In questo modo le predizioni di tutte le posizioni si calcolano in parallelo, accelerando la compressione. In decompressione, però, i simboli futuri non sono disponibili, e il decodificatore deve procedere in modo autoregressivo. Inoltre, per riprodurre esattamente gli stessi contesti, e quindi gli stessi logit, usati in compressione, non può sfruttare la KV cache, e deve eseguire un forward pass separato per ogni simbolo: la decompressione diventa così molto più costosa. L'inferenza autoregressiva con KV cache, invece, ha un costo simmetrico tra compressione e decompressione. La scelta tra le due modalità comporta quindi un compromesso tra la velocità di compressione e quella di decompressione. I lavori presenti nello stato dell'arte non sempre specificano quale modalità adottano, valutano poco o per nulla la decompressione, e non confrontano sistematicamente le due modalità.

**Codificatore finale.** Anche la scelta del codificatore lossless finale è una scelta progettuale. Nella pipeline statistica deve sfruttare le distribuzioni di probabilità prodotte dall'LLM, mentre nella pipeline di symbol ranking deve comprimere in modo efficiente una sequenza di interi. Nel primo caso la scelta è oggi limitata all'Arithmetic coding e alle sue varianti, discusse nell'[articolo sull'entropia](/posts/entropy-and-compression). Nel secondo, gli studi presenti nello stato dell'arte hanno adottato semplici codifiche a lunghezza fissa seguite da compressori general-purpose, come `bzip2` [@mittu2024] e `zlib` [@valmeekam2023].

## Conclusione

Abbiamo visto come un LLM, addestrato a prevedere il token successivo, sia per costruzione anche un ottimo modello per la compressione, e come le sue predizioni possano essere sfruttate in due modi diversi: accoppiandole a un codificatore entropico, nella pipeline statistica, oppure trasformandole in una sequenza di rank, nella pipeline di symbol ranking. La prima offre i rapporti di compressione migliori, la seconda un throughput molto più alto, ma entrambe restano ancora ordini di grandezza più lente dei compressori general-purpose. Abbiamo infine visto come ogni scelta progettuale, dalla dimensione del modello alla modalità di inferenza, sposti l'equilibrio tra rapporto di compressione, velocità di compressione e velocità di decompressione. Rendere questi compressori abbastanza veloci da essere usati in pratica è, oggi, la principale sfida aperta di quest'area di ricerca.

## Riferimenti

[adams2026] Adams, D. & Neubauer, L. & Kuo, P.-L. & Stoian, M. & Rückstieß, T. & Grabocka, J. & Borovica-Gajic, R. & Kipf, A. (2026). *High-Throughput LLM-Based Compression and What It Takes: A Systems Study of Inference Engines and Entropy Coding Optimizations*. arXiv:2610.17586.

[adler2026] Adler, A. & Tang, J. (2026). *Synchronizing Probabilities in Model-Driven Lossless Compression*. arXiv:2601.10678.

[bahdanau2015] Bahdanau, D. & Cho, K. & Bengio, Y. (2015). *Neural Machine Translation by Jointly Learning to Align and Translate*. ICLR 2015. arXiv:1409.0473.

[brown2020] Brown, T. B. & Mann, B. & Ryder, N. & Subbiah, M. & Kaplan, J. & Dhariwal, P. et al. (2020). *Language Models are Few-Shot Learners*. Advances in Neural Information Processing Systems, 33:1877–1901.

[chaitin2006] Chaitin, G. (2006). *Meta Math! The Quest for Omega*. Vintage Books.

[chamberland2026] Chamberland, J.-F. et al. (2026). *Prediction-Based Compression Using Large Language Models*. IEEE BITS the Information Theory Magazine.

[cleary1984] Cleary, J. G. & Witten, I. H. (1984). *Data Compression Using Adaptive Coding and Partial String Matching*. IEEE Transactions on Communications, 32(4):396–402.

[deletang2024] Delétang, G. & Ruoss, A. & Duquenne, P.-A. & Catt, E. & Genewein, T. & Mattern, C. & Grau-Moya, J. & Wenliang, L. K. & Aitchison, M. & Orseau, L. & Hutter, M. & Veness, J. (2024). *Language Modeling Is Compression*. ICLR 2024. arXiv:2309.10668.

[elman1990] Elman, J. L. (1990). *Finding Structure in Time*. Cognitive Science, 14(2):179–211.

[fenwick1997] Fenwick, P. (1997). *Symbol Ranking Text Compression with Shannon Recodings*. Journal of Universal Computer Science, 3(2):70–85.

[heurtel2025] Heurtel-Depeiges, D. & Ruoss, A. & Veness, J. & Genewein, T. (2025). *Compression via Pre-trained Transformers: A Study on Byte-Level Multimodal Data*. ICML 2025, PMLR 267. arXiv:2410.05078.

[hochreiter1997] Hochreiter, S. & Schmidhuber, J. (1997). *Long Short-Term Memory*. Neural Computation, 9(8):1735–1780.

[hu2022] Hu, E. J. & Shen, Y. & Wallis, P. & Allen-Zhu, Z. & Li, Y. & Wang, S. & Wang, L. & Chen, W. (2022). *LoRA: Low-Rank Adaptation of Large Language Models*. ICLR 2022. arXiv:2106.09685.

[mittu2024] Mittu, F. & Bu, Y. & Gupta, A. & Devireddy, A. & Ozdarendeli, A. E. & Singh, A. & Anumanchipalli, G. (2024). *FineZip: Pushing the Limits of Large Language Models for Practical Lossless Text Compression*. arXiv:2409.17141.

[alphazip2024] Narashiman, S. S. & Chandrachoodan, N. (2024). *AlphaZip: Neural Network-Enhanced Lossless Text Compression*. arXiv:2409.15046.

[nardone2026] Nardone, A. & Ferragina, P. (2026). *LLM-Based Source Code Compression via Thresholded Symbol Ranking*. AIxIA 2026 – Advances in Artificial Intelligence, LNCS vol. 17131, pp. 466–480. Springer. DOI: 10.1007/978-3-032-40774-0_34.

[radford2019] Radford, A. & Wu, J. & Child, R. & Luan, D. & Amodei, D. & Sutskever, I. (2019). *Language Models are Unsupervised Multitask Learners*. OpenAI Technical Report.

[sennrich2016] Sennrich, R. & Haddow, B. & Birch, A. (2016). *Neural Machine Translation of Rare Words with Subword Units*. Proceedings of ACL 2016, pp. 1715–1725.

[shannon1951] Shannon, C. E. (1951). *Prediction and Entropy of Printed English*. Bell System Technical Journal, 30(1):50–64.

[shkarin2002] Shkarin, D. (2002). *PPM: One Step to Practicality*. Proceedings of the Data Compression Conference (DCC 2002), pp. 202–211.

[valmeekam2023] Valmeekam, C. S. K. & Narayanan, K. & Kalathil, D. & Chamberland, J.-F. & Shakkottai, S. (2023). *LLMZip: Lossless Text Compression using Large Language Models*. arXiv:2306.04050.

[vaswani2017] Vaswani, A. & Shazeer, N. & Parmar, N. & Uszkoreit, J. & Jones, L. & Gomez, A. N. & Kaiser, Ł. & Polosukhin, I. (2017). *Attention Is All You Need*. Advances in Neural Information Processing Systems, 30.
