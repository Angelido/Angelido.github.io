In a [previous article](/posts/entropy-and-compression) we introduced a few key concepts, such as Shannon entropy and the formal definition of lossless compression, and we surveyed the three main paradigms to which general-purpose compressors belong, closing with a brief mention of neural compressors. In this article we look in detail at how lossless compressors that use neural language models inside their pipeline actually work. We will focus on the case where the neural model is a *Large Language Model* (LLM), since these are the models most widely used in the state of the art of this research area; the concepts we present, however, apply to almost every autoregressive neural model and, with the appropriate adjustments, to any neural language model.

Before we start, one point deserves clarification: although the compressors we present can, with some care, compress any kind of data, they have been studied mainly for text files, that is, for the same kind of data language models are trained on and on which they therefore perform best. For this reason, in the rest of the article we will assume that the files to compress are textual.

---

## Large Language Models

A *Large Language Model* is a neural network, with anywhere from a few hundred million to hundreds of billions of parameters, trained on huge amounts of text to perform a task that is very simple to state: given a piece of text, predict how it continues. Text is not processed character by character. It is first split into *tokens*, units that can be whole words, pieces of words or single characters, taken from a fixed vocabulary of a few tens of thousands of entries and built with algorithms such as *Byte Pair Encoding* [@sennrich2016]. From the model's point of view, then, a text is a sequence of symbols over a finite alphabet: exactly the kind of object compressors work on.

The idea of using neural networks to model sequences is much older than LLMs. *Recurrent Neural Networks* (RNNs) [@elman1990] read a sequence one symbol at a time, updating at each step an internal state that summarises everything seen so far. In practice, however, RNNs struggle to retain information over many steps, because the training signal tends to vanish as it propagates backwards through the sequence. *Long Short-Term Memory* networks (LSTMs) [@hochreiter1997] mitigated this problem by introducing *gating* mechanisms, which decide what information to keep in the state and what to forget, and for years they were the reference architecture for language modelling. A structural limitation remained, though: processing is inherently sequential, and the whole past must be squeezed into a fixed-size state.

The turning point came with the *attention* mechanism, first introduced to support recurrent networks in machine translation [@bahdanau2015]: instead of relying only on its internal state, the model can, at every step, "look" directly at all previous positions and weigh them by their relevance. The *Transformer* [@vaswani2017] then took the idea to its logical conclusion, removing recurrence altogether and building the entire architecture around attention. This has two fundamental consequences: every position has direct access to the whole preceding context, without going through a bottleneck, and training on a sequence can be parallelised across all positions at once. It is above all the second property that made it possible to train ever larger models on ever larger amounts of text [@radford2019][@brown2020], giving rise to the LLMs we know today.

:::figure[assets/img/llm_next_token.svg]
**Figure 1.** How an LLM goes from a context to a probability distribution over the next token. The context tokens are turned into vectors (*embeddings*) and pass through a stack of Transformer blocks, each made of a self-attention layer and a feed-forward network. The raw scores (*logits*) produced at the last position go through a softmax and become a probability distribution over the whole vocabulary. The chosen token is appended to the context and the process repeats.
:::

The way an autoregressive LLM works, sketched in Figure 1, can be summarised as follows. The context tokens are converted into numerical vectors (*embeddings*), enriched with information about their position in the sequence, and pass through a stack of identical blocks. In each block, a *self-attention* layer lets every position gather information from the previous positions, while a *feed-forward* network processes each position separately. A *causal mask* prevents each position from looking at the following ones: the prediction of the token at position \(t\) depends only on the tokens before it. At the output of the last block, the vector associated with the last position is turned into a vector of scores, the *logits*, one for each token in the vocabulary, which a *softmax* function converts into a probability distribution over the next token. To generate text, a token is chosen from this distribution (the most likely one, or a sampled one), appended to the context, and the process repeats.

The model is trained precisely on this task: on huge text corpora, its parameters are adjusted so as to assign ever higher probability to the token that actually follows each context. As we will see shortly, this is exactly what makes LLMs natural tools for compression.

## From prediction to compression

General-purpose compressors exploit the statistical redundancy of blocks of symbols, but they do not explicitly capture the linguistic regularities of text, potentially missing opportunities for better compression. Gregory Chaitin summarised the link between the two in a slogan [@chaitin2006].

:::principle[Compression is comprehension]
To compress data well, one has to capture its structure: the better a model understands the dependencies among the symbols of a sequence, the fewer bits are needed to describe it.
:::

Capturing the structure of data therefore requires a model able to learn the dependencies, possibly very sophisticated ones, that may exist among its symbols. One way to exploit such a model is *predictive* compression, already encountered when discussing [statistical compressors](/posts/entropy-and-compression), where the model estimates the probability of the next symbol given a preceding context. The model thus performs the *next-symbol prediction* task, which we formalise as follows.

:::definition[Next-symbol prediction]
Let \(s_1 \dots s_{t-1}\) be a sequence of symbols over a finite alphabet \(\Sigma\), and let \(W_{t,k} = s_{t-k} \dots s_{t-1}\) denote its last \(k\) symbols, i.e., the current context of length \(k\). A model performs *next-symbol prediction* if, given the context \(W_{t,k}\), it produces a probability distribution \(p(\cdot \mid W_{t,k})\) over \(\Sigma\) for the next symbol \(s_t\).
:::

During compression, the entire sequence \(S = s_1 \dots s_n\) is available to the encoder, while the model estimates the probability of each symbol from the context that precedes it. The key idea is that the higher the probability assigned to the true symbol, the fewer bits are required to encode it: it is the same *golden rule* we met in the [article on entropy](/posts/entropy-and-compression), applied symbol by symbol.

Modern neural language models, and LLMs in particular, are naturally suited to this task. An autoregressive LLM defines a joint probability distribution over sequences through the chain rule:

\[
p_\theta(S) = \prod_{t=1}^{n} p_\theta(s_t \mid s_1 \ldots s_{t-1}),
\]

where \(\theta\) denotes the model parameters, and it is typically trained by minimising the negative log-likelihood of the training data:

\[
\begin{equation}
\mathcal{L}(\theta) = -\sum_{t=1}^{n} \log_2 p_\theta(s_t \mid s_1 \ldots s_{t-1}).
\end{equation}
\]

This objective directly encourages the model to assign high probability to the true next symbol, which makes autoregressive LLMs a natural instance of next-symbol predictors in the sense of Definition 1. Moreover, unlike classical predictors such as PPM and its variants [@cleary1984][@shkarin2002], which rely mainly on exact matches with previously observed contexts, LLMs learn contextual representations through attention [@vaswani2017] and large-scale training. This allows them to capture complex lexical, syntactic and long-range dependencies.

A predictive model alone, however, is not enough to achieve good compression: its probability estimates must be coupled with a suitable coding, or transformation, scheme.

## LLM-based compression pipelines

At present, LLM-based compressors can be broadly divided into two families of pipelines, which differ in how the predictions of the model are exploited by the coding stage.

### The statistical pipeline

This pipeline follows the statistical paradigm, and therefore splits compression into a *modeling* stage and a *coding* stage. In the modeling stage, an LLM performs the next-symbol prediction of Definition 1.

Let \(S = s_1 \ldots s_n\) be the sequence to compress. Since an LLM cannot be queried on an empty input, a special start-of-sequence symbol \(\tilde{s}_0\) is prepended to \(S\): it carries no information, but it provides an initial context for the first prediction. The context of \(s_t\) is thus the full prefix \(W_{t,t} = \tilde{s}_0 s_1 \ldots s_{t-1}\), and the prediction is formalised as follows.

:::definition[LLM-based prediction]
Given a context \(W_{t,t}\) of length \(t\), an LLM \(\mathcal{M}_\theta\) performs *LLM-based prediction* by taking \(W_{t,t}\) as input and producing a vector of \(|\Sigma|\) logits \(\mathbf{z}_t \in \mathbb{R}^{|\Sigma|}\), one per symbol of \(\Sigma\). The softmax function then converts these logits into a probability distribution over the next symbol:

\[
\begin{equation}
p_\theta(a_i \mid W_{t,t}) = \frac{e^{\mathbf{z}_t[i]}}{\sum_{j=0}^{|\Sigma|-1} e^{\mathbf{z}_t[j]}}, \qquad a_i \in \Sigma.
\end{equation}
\]
:::

At each step, the coding stage uses the distribution produced by the modeling stage to encode the current symbol. As in classical statistical compressors, an entropy coder is used for this purpose; state-of-the-art approaches have predominantly used Arithmetic coding and its variants, already described in the [article on entropy](/posts/entropy-and-compression). Ideally, encoding \(s_t\) requires \(-\log_2 p_\theta(s_t \mid W_{t,t})\) bits: the total code length thus coincides with the training objective \(\mathcal{L}(\theta)\) of Equation (1) [@deletang2024]. In other words, a model trained to predict well is, by construction, a model trained to compress well. After encoding, \(s_t\) is appended to the context and becomes available for the next prediction, making the process autoregressive. Figure 2 illustrates the whole process.

:::figure[assets/img/llm_entropy_pipeline.svg]
**Figure 2.** The LLM-based statistical pipeline. The input text is preprocessed (tokenization, batching, …) and fed through a context window to an LLM; its logits go through a softmax and become a probability distribution, from which the probability of the true next symbol is passed to an entropy coder that outputs the compressed bitstream. The encoded symbol is then appended to the context.
:::

The best current statistical pipelines achieve remarkable compression ratios, substantially outperforming general-purpose compressors [@valmeekam2023][@mittu2024] and even `cmix`, a Hutter-Prize-level compressor, with a 60% smaller compressed size on recent technical documents [@chamberland2026]. The same approach has also been shown to outperform standard compressors on audio and images [@deletang2024][@heurtel2025].

The price is throughput: compression times are more than six orders of magnitude higher than those of `gzip` [@valmeekam2023]. Model inference is the main source of this cost, but not the only one: the coder must sequentially generate and process a full distribution at every step and, once inference is batched, it can itself become the bottleneck. The Arithmetic coding variant of *FineZip*, for instance, did not benefit from batching and still required about nine days to compress 10 MB on a single GPU [@mittu2024]. Recent works have therefore also targeted the efficiency of the coder, for instance by implementing range coding directly on the GPU, thus avoiding the transfer of the distributions to the CPU [@adams2026]. With this improvement the cost of the coder falls back below that of inference, although it remains non-negligible.

### The symbol ranking pipeline

The limited throughput of the statistical pipeline has motivated a different approach, which still exploits the predictive power of LLMs while avoiding the slow entropy coding step. Following the *symbol ranking* principle, originally introduced by Shannon [@shannon1951] and later revisited by Fenwick [@fenwick1997], the idea is not to encode the predicted probability distributions directly, but to use them to transform the input into a sequence of integers that is expected to be much easier to compress. We begin the formalisation of this approach by introducing the notion of *rank*.

:::definition[Rank]
Let \(p(\cdot \mid W_{t,k})\) be a probability distribution over the alphabet \(\Sigma\), conditioned on the preceding context \(W_{t,k}\) of length \(k\). Let \(\Sigma_t = (a_0, \ldots, a_{|\Sigma|-1})\) be an ordering of \(\Sigma\) such that 
\[ p(a_0 \mid W_{t,k}) \geq \dots \geq p(a_{|\Sigma|-1} \mid W_{t,k}) \, ,\]
with ties broken by a deterministic rule. The *rank* of a symbol \(s_t \in \Sigma\), denoted \(\operatorname{Rank}(s_t \mid W_{t,k})\), is the unique index \(i\) such that \(s_t = a_i\).
:::

In his original formulation, Shannon described three symbol ranking methods, which differ in how ranks are represented:

1. the first method outputs a rank only when the corresponding symbol is the most probable one (rank \(0\)), and treats all other symbols as *exceptions*, encoding them explicitly;
2. the second method always outputs the rank of the next symbol, whatever it is;
3. the third method combines the two, explicitly representing ranks below a given *threshold* and treating all remaining symbols as exceptions.

In the state of the art, LLM-based approaches all focused on Shannon's second method [@valmeekam2023][@mittu2024][@alphazip2024], while in our work [@nardone2026] we introduced, for the first time, the variants corresponding to the first and third methods as well. Here we formalise all three of Shannon's variants in a single LLM-based symbol ranking pipeline.

:::definition[LLM-based symbol ranking]
Let \(S = s_1 \ldots s_n\) be an input sequence, and let \(\tilde{s}_0\) be the special start-of-sequence symbol prepended to \(S\) to initialise the prediction context. Let \(\mathcal{M}_\theta\) be an LLM whose next-symbol predictions are defined as in Definition 2. Given a threshold \(T \in \mathbb{Z}^+ \cup \{\infty\}\), the *symbol ranking* transformation maps \(S\) to a pair \((R, E)\), where \(R = r_1 \ldots r_n\) is defined as

\[
r_t =
\begin{cases}
\operatorname{Rank}(s_t \mid W_{t,t}) & \text{if } \operatorname{Rank}(s_t \mid W_{t,t}) < T,\\
T & \text{otherwise},
\end{cases}
\]

and \(E\) is the sequence of symbols \(s_t\) for which \(r_t = T\), in their original order. The integer \(T\) thus acts as an *escape* symbol.
:::

:::observation
The three methods introduced by Shannon correspond to the following choices: \(T = 1\) yields the first method, \(T = \infty\) the second, and \(1 < T < \infty\) the third. With \(T = \infty\) no symbol is ever escaped, so \(E\) is empty: this is the setting adopted by all LLM-based symbol ranking approaches [@valmeekam2023][@mittu2024][@alphazip2024] preceding our work [@nardone2026].
:::

Since the softmax is monotone, ranks can be computed directly from the logits, without evaluating the probability distributions of Equation (2). Moreover, since symbol ranking is a *transformation* of the input rather than an encoding, the rank sequence \(R\) and, when \(T\) is finite, the exception sequence \(E\) still have to be encoded. Works in the state of the art have adopted simple representations, such as ASCII [@alphazip2024] or fixed-width encoding [@nardone2026], or have left the encoding strategy unspecified [@valmeekam2023][@mittu2024]. To further compress these representations, a general-purpose compression stage is then added, using both dictionary-based and block-sorting compressors, such as `zstd` and `bzip2`. Figure 3 illustrates the overall process.

:::figure[assets/img/llm_rank_pipeline.svg]
**Figure 3.** The thresholded LLM-based symbol ranking pipeline. The input text is preprocessed and fed through a context window to an LLM, which outputs a vector of logits. The rank of the true next symbol is compared with the threshold \(T\): ranks below \(T\) go to the sequence of ranks, the other symbols to the exception list. Both are passed to a compressor (rank encoding plus, optionally, a general-purpose compressor) that outputs the compressed bitstream.
:::

Works in the state of the art have shown that LLM-based symbol ranking outperforms general-purpose compressors in compression ratio, although it is less effective than the statistical pipeline [@valmeekam2023][@mittu2024]. In terms of throughput, on the other hand, it is considerably faster than the statistical pipeline, because ranks can be computed directly on the GPU, transferring only the resulting integers to the CPU. For instance, *FineZip* reduces the compression time of a 10 MB text from approximately nine days to 250 minutes, while the compressed size grows from 7.97% to 12.8% of the original [@mittu2024]. LLM-based symbol ranking nevertheless remains several orders of magnitude slower than general-purpose compressors.

### Guaranteeing losslessness

Since we are dealing with lossless compression, we must make sure that the decoder can reconstruct the input sequence \(S\) *exactly*.

:::theorem
Assume that the model \(\mathcal{M}_\theta\) produces the same logits for identical contexts, and that ties in Definition 3 are broken deterministically. Then both the LLM-based statistical pipeline and the LLM-based symbol ranking pipeline are lossless.
:::

:::proof
The final coding stage is lossless in both pipelines: Arithmetic coding (or one of its variants) recovers the encoded sequence given the same probability distributions, while decoding in the symbol ranking pipeline (including general-purpose decompression, when used) exactly recovers the pair \((R, E)\).

We prove by induction on \(t\) that each symbol \(s_t\) is recovered correctly. The base case is given by the special start-of-sequence symbol \(\tilde{s}_0\), which is known to both the encoder and the decoder. Assume that the decoder has recovered \(s_1, \ldots, s_{t-1}\). It can therefore build the context \(W_{t,t} = \tilde{s}_0 s_1 \ldots s_{t-1}\), identical to the one used by the encoder. By assumption, the model produces the same logits, and hence the same probability distribution and the same ordering \(\Sigma_t\) used by the encoder. In the statistical pipeline, the decoder uses this distribution to identify the symbol corresponding to the encoded interval, thereby recovering \(s_t\). In the symbol ranking pipeline, if \(r_t < T\) the decoder recovers \(s_t = a_{r_t}\); otherwise, it recovers \(s_t\) as the next unread symbol of \(E\).
:::

The assumption on the logits is the most delicate one: it requires deterministic inference, which is not guaranteed across different hardware or software environments, where even small numerical discrepancies may cause the decoder to diverge from the encoder [@adler2026]. However, since LLM-based compression targets large archives, compression and decompression can reasonably be performed on the same hardware. We therefore assume that both phases use the same model, the same numerical precision and the same inference procedure. Finally, decompression has so far received little attention in the literature, even though its computational cost can exceed that of compression depending on the inference mode (see the next section): a further obstacle to the practical adoption of these compressors.

## Design choices

Beyond the choice of pipeline, LLM-based compressors involve several implementation choices that affect compression ratio and throughput, often entailing a trade-off between the two.

**Model.** Larger models generally provide better predictions, but they are also slower than smaller ones. Heurtel-Depeiges et al. [@heurtel2025] showed that models with only a few million parameters can outperform general-purpose compressors even when the size of the model itself is taken into account.

**Data representation.** LLM-based compressors operate either at the token level or at the byte level. For text compression, tokenization is the natural choice, and it is adopted by nearly all existing approaches. In this case, however, the tokenizer must be assumed to be losslessly invertible, which adds a further assumption to Theorem 1. Alternatively, byte-level approaches operate directly on the input bytes, without tokenization [@deletang2024][@heurtel2025]. This choice is particularly interesting because, using models trained on byte sequences, it also makes it possible to compress data other than text, such as images and audio.

**Context windows and batching.** The LLM cannot always receive the entire prefix \(W_{t,t}\): the cost of attention grows with the context length, and LLMs support only finite context windows. State-of-the-art approaches address this limitation with either a *static* or a *dynamic* window. With a static window, a fixed size \(w\) is chosen, and each symbol is predicted from its \(w\) preceding symbols \(W_{t,w}\) (or from all available ones, near the start of the sequence). With a dynamic window, instead, the input is split into independent *chunks* of \(c\) symbols, and the context is reset to \(\tilde{s}_0\) at the beginning of each chunk. Chunks can then be processed in parallel as *batches*, exploiting GPU parallelism and substantially improving throughput, as shown in [@mittu2024]. The price is the loss of dependencies across chunk boundaries, and a poorer context for the first symbols of each chunk, which degrades compression. This yields a trade-off between compression ratio and throughput, analogous to the one given by the block size in general-purpose compressors such as `bzip2`.

**Fine-tuning.** Most works use pretrained models without further adapting them to the data being compressed, an approach referred to as *offline compression*. Conversely, *online compression* fine-tunes the model on the input data immediately before compressing it, as in [@mittu2024], which uses LoRA [@hu2022]. Although adapting to the data can improve predictions, the cost of fine-tuning makes online compression unattractive, given the already high inference cost. A related approach is the *domain adaptation* used in [@alphazip2024], in which the model is fine-tuned once on a domain-specific corpus, so that compression remains offline.

**Inference mode.** Inference can be performed in two modes. The first is *autoregressive inference*, where the model predicts one symbol at a time and appends it to the context before computing the next prediction. This approach typically uses a *KV cache*, which stores and reuses the representations (the attention keys and values) of previous tokens to reduce the cost of inference. The second is *teacher forcing*, which exploits the fact that the whole input is already available during compression: each chunk is processed with a single *forward pass* of the model, with the causal mask preventing each position from seeing future symbols. In this way the predictions for all positions are computed in parallel, speeding up compression. During decompression, however, future symbols are not available, so the decoder must proceed autoregressively. Moreover, to reproduce exactly the same contexts, and hence the same logits, used during compression, it cannot exploit the KV cache, and it must run a separate forward pass for each symbol: decompression thus becomes considerably more expensive. Autoregressive inference with a KV cache, instead, has a symmetric cost between compression and decompression. Choosing between the two modes therefore entails a trade-off between compression speed and decompression speed. Works in the state of the art do not always specify which mode they adopt, provide little to no evaluation of decompression, and do not systematically compare the two modes.

**Final coder.** The choice of the final lossless coder is another design choice. In the statistical pipeline it must exploit the probability distributions produced by the LLM, whereas in the symbol ranking pipeline it must efficiently compress a sequence of integers. In the first case, the choice is currently limited to Arithmetic coding and its variants, discussed in the [article on entropy](/posts/entropy-and-compression). In the second, works in the state of the art have adopted simple fixed-width encodings followed by general-purpose compressors, such as `bzip2` [@mittu2024] and `zlib` [@valmeekam2023].

## Conclusion

We have seen how an LLM, trained to predict the next token, is by construction also an excellent model for compression, and how its predictions can be exploited in two different ways: by coupling them with an entropy coder, in the statistical pipeline, or by turning them into a sequence of ranks, in the symbol ranking pipeline. The former offers the best compression ratios, the latter a much higher throughput, but both are still orders of magnitude slower than general-purpose compressors. Finally, we have seen how every design choice, from the size of the model to the inference mode, shifts the balance between compression ratio, compression speed and decompression speed. Making these compressors fast enough to be used in practice is, today, the main open challenge of this research area.

## References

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
