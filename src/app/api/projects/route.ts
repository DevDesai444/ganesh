import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import { v4 as uuidv4 } from 'uuid';
import { sanitizeFolder, uniqueFolder, uploadTex, uploadJD } from '@/lib/storage';

const DEFAULT_LATEX = String.raw`\documentclass[letterpaper,10.99pt]{article}
\usepackage{latexsym}
\usepackage[empty]{fullpage}
\usepackage{titlesec}
\usepackage{marvosym}
\usepackage[usenames,dvipsnames]{color}
\definecolor{UI_blue}{RGB}{0,112,192}
\usepackage{verbatim}
\usepackage{setspace}
\usepackage{enumitem}
\usepackage[hidelinks]{hyperref}
\PassOptionsToPackage{hyphens}{url}
\usepackage{url}
\usepackage{fancyhdr}
\usepackage[english]{babel}
\usepackage{tabularx}
\input{glyphtounicode}
%----------FONT OPTIONS----------
\usepackage{mathptmx}
\pagestyle{fancy}
\fancyhf{}
\fancyfoot{}
\renewcommand{\headrulewidth}{0pt}
\renewcommand{\footrulewidth}{0pt}
% Adjust margins
\addtolength{\oddsidemargin}{-0.74in}
\addtolength{\evensidemargin}{-0.74in}
\addtolength{\textwidth}{1.3in}
\addtolength{\topmargin}{-0.75in}
\addtolength{\textheight}{1.55in}
\urlstyle{same}
\raggedbottom
\setlength{\tabcolsep}{0in}
\setlength{\spaceskip}{0.25em}
\setstretch{0.9}
\tolerance=1000
\hyphenpenalty=10000
\exhyphenpenalty=10000
\emergencystretch=2em
% Sections formatting
\titleformat{\section}{
\vspace{-4pt}\scshape\large
}{}{0em}{}[\color{black}\titlerule \vspace{-5pt}]
\pdfgentounicode=1
%-------------------------
% Custom commands
\newcommand{\resumeItem}[1]{
\item\small{
{#1 \vspace{-2pt}}
}
}
\newcommand{\resumeSubheading}[4]{
\vspace{-2pt}\item
\begin{tabular*}{0.97\textwidth}[t]{l@{\extracolsep{\fill}}r}
\textbf{#1} & #2 \\
\textit{\small#3} & \textit{\small #4} \\
\end{tabular*}\vspace{-7pt}
}
\newcommand{\resumeSubSubheading}[2]{
\item
\begin{tabular*}{0.97\textwidth}{l@{\extracolsep{\fill}}r}
\textit{\small#1} & \textit{\small #2} \\
\end{tabular*}\vspace{-7pt}
}
\newcommand{\resumeProjectHeading}[2]{
\item
\begin{tabular*}{0.97\textwidth}{l@{\extracolsep{\fill}}r}
\small#1 & #2 \\
\end{tabular*}\vspace{-7pt}
}
\newcommand{\resumeSubItem}[1]{\resumeItem{#1}\vspace{-4pt}}
\renewcommand\labelitemii{$\vcenter{\hbox{\tiny$\bullet$}}$}
\newcommand{\resumeSubHeadingListStart}{\begin{itemize}[leftmargin=0.15in, label={}]}
\newcommand{\resumeSubHeadingListEnd}{\end{itemize}}
\newcommand{\resumeItemListStart}{\begin{itemize}}
\newcommand{\resumeItemListEnd}{\end{itemize}\vspace{-5pt}}
%-------------------------------------------
\begin{document}
%----------HEADING----------
\vspace{0.5em}
\noindent\noindent\textbf{\Huge \scshape Dev ~ Desai $|$ Machine ~ Learning ~ Engineer}
\vspace{-0.6em}
\begin{center}
\small San Jose, CA (\textit{Open to relocate})\hspace{0.5em}$|$\hspace{0.5em}\small +1 716-256-4220\hspace{0.5em}$|$\hspace{0.5em}\href{mailto:devchira@buffalo.edu}{\color{UI_blue}\underline{devchira@buffalo.edu}}\hspace{0.5em}$|$\hspace{0.5em}\href{https://www.linkedin.com/in/devdesai444/}{\color{UI_blue}\underline{linkedin.com/in/devdesai444}}\hspace{0.5em}$|$\hspace{0.5em}\href{https://github.com/DevDesai444}{\color{UI_blue}\underline{github.com/DevDesai444}}
\end{center}
%-----------EXPERIENCE-----------
\vspace{-1.5em}
\section{\textbf{Experience}}
\resumeSubHeadingListStart

\resumeSubheading
{\href{https://github.com/googlecolab/google-colab-cli.git}{\color{UI_blue}\underline{Google (Colab team)}}}{\textbf{Aug. 2026 - Present}}
{Machine Learning Engineer (Open Source Contributor)}{Mountain View, CA}
\resumeItemListStart
\resumeItem{Scaled the \textbf{Colab MCP} server from \textbf{single scratchpad} to \textbf{10+ concurrent GPU notebook sessions} for \textbf{AI coding agents} through \textbf{WebSocket} session multiplexing on \textbf{FastMCP} and \textbf{anyio} streams attaching live \textbf{Google Drive} notebooks.}
\resumeItem{Eliminated \textbf{30s} timeout crashes and \textbf{100\%} \textbf{.ipynb} download corruption in \textbf{Colab CLI} for headless \textbf{A100} and \textbf{H100 GPU} training with \textbf{Pydantic} and \textbf{JSON} serialisation over \textbf{Jupyter} kernel sockets with automated integration test suites.}
\resumeItemListEnd

% \resumeSubheading
% {\href{https://github.com/DevDesai444/emdash.git}{\color{UI_blue}\underline{Emdash (Y Combinator W26)}}}{\textbf{Dec. 2025 - Present}}
% {AI Engineer (Open Source)}{San Francisco, CA}
% \resumeItemListStart
% \resumeItem{Optimised an object-oriented \textbf{TypeScript} runtime on \textbf{Node.js} for an \textbf{AI coding assistant} used by \textbf{5,000+ engineers} hitting \textbf{11.4k tokens/sec} on \textbf{21 concurrent LLM agents} (\textbf{Claude Code} and \textbf{Cursor}) inside isolated \textbf{Git worktrees}.}
% \resumeItem{Improved execution reliability to \textbf{0.3\%} from \textbf{12\% failure rate} with \textbf{multi-tenant process isolation} on \textbf{180 typed TypeScript RPC contracts} over pooled \textbf{SSH} transport and functional state reducers that checkpoint to \textbf{SQLite} via \textbf{Drizzle ORM}.}
% \resumeItemListEnd

\resumeSubheading
{Amneal Pharmaceuticals}{\textbf{May 2026 - Aug. 2026}}
{Machine Learning Engineering Intern}{New York City, NY}
\resumeItemListStart
% \resumeItem{Developed an asynchronous \textbf{LangChain} sub-agent platform for automating long horizon FDA filing compliance review using \textbf{React}, \textbf{Python FastAPI}, and \textbf{AWS RDS}, cutting review time from \textbf{4 hrs} down to \textbf{25 mins} for a team of \textbf{12 analysts}.}

\resumeItem{Developed an asynchronous \textbf{LangChain} sub-agent platform automating long horizon FDA filing compliance workflows using \textbf{React}, \textbf{Python FastAPI}, and \textbf{AWS RDS}, cutting review time from \textbf{4 hrs} down to \textbf{25 mins} for a team of \textbf{12 analysts}.}

% \resumeItem{Distilled \textbf{Llama 3.1-70B} into an \textbf{8B student} on \textbf{2xA100 GPUs} with \textbf{PyTorch} and \textbf{PEFT LoRA} under \textbf{KL divergence loss} over teacher logits achieving \textbf{87.6\% recall} on a 500 file benchmark at \textbf{10x lower inference cost}.}
\resumeItem{Deployed \textbf{Llama 3.1-8B} distilled from \textbf{70B teacher} using \textbf{PyTorch} at \textbf{10x lower inference cost} on-premise via \textbf{vLLM} by applying \textbf{PagedAttention} to manage \textbf{KV cache} and \textbf{continuous batching}, maintaining \textbf{p95 TTFT $<$200ms} and \textbf{inter-token latency $<$25ms}.}

% \resumeItem{Deployed \textbf{Llama 3.1-8B} on-premise via \textbf{vLLM} by applying \textbf{PagedAttention} to manage \textbf{KV cache} and \textbf{continuous batching}, maintaining \textbf{p95 TTFT $<$200ms} and \textbf{inter-token latency $<$25ms}.}

\resumeItemListEnd

\resumeSubheading
{University at Buffalo (SUNY)}{\textbf{Aug. 2025 - May 2026}}
{Graduate Research Assistant}{Buffalo, NY}
\resumeItemListStart
\resumeItem{Developed a \textbf{multi-turn RL environment} with \textbf{200+ CUDA decode kernel tasks} for \textbf{16 LLM architectures (attention, recurrent, MoE)} and \textbf{5 quantisation schemes} to train LLM to assist \textbf{generate code for fused megakernel} through iterative execution feedback under \textbf{GRPO}.}
\resumeItem{Created a \textbf{hack resistant grading pipeline} with \textbf{sandboxed execution}, \textbf{PTX allow-listing} and \textbf{p99 fp32 vs bf16 tolerance bands} calibrated over \textbf{1000 problems/task} and anchored speedup rewards to the \textbf{memory bandwidth roofline} at \textbf{50 to 300x above timing noise}.}
\resumeItemListEnd

\resumeSubheading
{ARROW Electronics}{\textbf{Jan. 2025 - Jun. 2025}}
{Machine Learning Engineering Intern}{Ahmedabad, India}
\resumeItemListStart
\resumeItem{Implemented \textbf{GPTVQ, QuIP\# and QTIP} vector quantisation on \textbf{Llama 2} and \textbf{Llama 3} for \textbf{edge GPU} and \textbf{ML accelerator architectures} reaching \textbf{sub-4-bit compression} with \textbf{$<$2\% perplexity degradation}.}
\resumeItem{Engineered \textbf{group wise 4 bit quantised LLM inference} on \textbf{NVIDIA Jetson Orin SoC} through \textbf{fused dequantisation} and \textbf{GEMM CUDA kernel} implementation, reducing \textbf{4x memory bandwidth overhead} during token generation.}
% \resumeItem{Rewrote a \textbf{transformer attention kernel} in \textbf{CUDA} and \textbf{Triton}, reaching \textbf{2.4$\times$ throughput} over production on \textbf{H100s} with \textbf{numerical parity}.}
\resumeItemListEnd

\resumeSubheading
{Indian Space Research Organisation (ISRO)}{\textbf{Apr. 2024 - Jul. 2024}}
{Guidance, Navigation and Control Research Intern}{Ahmedabad, India}
\resumeItemListStart
\resumeItem{\mbox{Designed \textbf{Differential GPS tracking algorithm} for lunar navigation with \textbf{Extended Kalman Filter} by propagating covariance matrix and Kalman} gain updates in parallel \textbf{OpenMP} threads for \textbf{8.3x speedup} and reduce \textbf{3D RMSE} from \textbf{127m to 1.29m}, presented at \href{https://ioag.org/Cislunar\%20PNT\%20Workshop/1b.\%20Overview\%20of\%20Lunar\%20PNT\%20Frameworks\%20\%26\%20Systems\%20(Part\%20II)/03\%20Pseudolite\%20System\%20for\%20Lunar\%20PNT_Cislunar_Workshop_11_Feb2025_Ashish_ISRO_FINAL.pdf}{\color{UI_blue}\textbf{United Nations ICG18}}.}
\resumeItem{Trained a \textbf{YOLOv8n} object detection and classification on \textbf{19,684 LROC Narrow-Angle Camera} dataset at \textbf{78.4\% AP} quantised to \textbf{INT8} using \textbf{TensorRT} achieving \textbf{52 FPS on Jetson Orin} with \textbf{67\% smaller memory footprint}.}
\resumeItemListEnd

\resumeSubheading
{Indian Institute of Technology, Roorkee}{\textbf{May 2023 - Jul. 2023}}
{Signal Processing Research Intern}{Roorkee, India}
\resumeItemListStart
\resumeItem{Engineered an \textbf{industrial bearing fault sensing and classification system} that mines \textbf{vibration sensor data} from \textbf{2 accelerometers} placed \textbf{90deg out of phase}, applying \textbf{time-series analysis} for \textbf{real-time statistical fault localisation}.}
\resumeItem{Applied feature extraction using \textbf{wavelet digital filtering} and \textbf{time-frequency analysis}, then applied \textbf{6 statistical learning methods} including \textbf{Fisher Score}, \textbf{Information Gain}, \textbf{Lasso}, \textbf{ReliefF}, \textbf{OMP}, and \textbf{Variance Thresholding} to identify highest-signal feature subsets.}
\resumeItem{Achieved \textbf{98\% classification accuracy} with \textbf{8.9\% gain} over untuned baselines by applying \textbf{GridSearchCV hyperparameter optimization} on \textbf{SVM} and \textbf{KNN classifiers}, validating \textbf{Fisher Score} as the top-performing selection method on vibration-domain data.}
\resumeItemListEnd

\resumeSubHeadingListEnd
%-----------PROJECTS-----------
\vspace{-1.3em}
\section{\textbf{Projects}}
\vspace{-0.3em}
\resumeSubHeadingListStart

% \resumeProjectHeading
% {\href{https://www.aiper.space}{\color{UI_blue}\textbf{Aiper Space (European Space Agency BIC)}} $|$ \emph{Next.js, TypeScript, Fastify, AWS Aurora, Yjs CRDT, WebSocket, LangGraph, Docker, Kubernetes, Qdrant}}{}
% \resumeItemListStart
% \resumeItem{Led full stack development of a \textbf{GenAI document platform} on \textbf{Next.js} and \textbf{TypeScript} over \textbf{25 Fastify REST APIs} backed by \textbf{AWS Aurora} for \textbf{100+ users} to manage real time concurrent updates in \textbf{Yjs CRDT rooms} on \textbf{WebSocket} with \textbf{RBAC grants}.}
% \resumeItem{\mbox{Designed \textbf{deepagents supervisor} on \textbf{LangGraph} to run \textbf{3 agents} in \textbf{Docker containers} on \textbf{Kubernetes (EKS)} to draft \textbf{ECSS compliant documents}.}}
% \vspace{-1em}
% \resumeItem{Built a \textbf{multi tenant semantic context layer} on \textbf{Qdrant}, filtering \textbf{3072 dim embeddings} by user access across \textbf{5 payload indexes}.}
% \resumeItem{\mbox{Won \textbf{Telespazio T-TeC} with \textbf{EUR 50,000 grant} from the \textbf{European Space Agency (BIC)}, Milan onboarding \textbf{100+ users} from \textbf{ESA} and \textbf{ArgoTech}.}}
% \resumeItemListEnd
\resumeProjectHeading
{\href{https://doi.org/10.1109/ICECCME62383.2024.10797138}{\color{UI_blue}\textbf{Ultra-Lightweight Automatic Modulation Classifier on STM32L4}} $|$ \emph{Python, C++, TensorFlow Lite, STM32L4, MATLAB, ADALM Pluto SDR}}{}
\resumeItemListStart
\resumeItem{Designed a \textbf{1D CNN} classification using \textbf{depthwise separable convolutions} and architecture optimisation, achieving \textbf{79\% accuracy} at \textbf{95.42\% memory reduction} to enable deployment on \textbf{resource constrained edge devices}.}
\resumeItem{Deployed the quantised model on \textbf{ARM Cortex-M4 STM32L4 microcontroller} using C firmware with STM32 HAL drivers within \textbf{79.87 KB flash} and \textbf{100.01 KB RAM}, building the \textbf{real-time on-device inference pipeline} with \textbf{TensorFlow Lite} and \textbf{INT8 quantisation}.}
\resumeItem{\mbox{Generated sensor dataset of \textbf{30K+ samples} with \textbf{Rayleigh fading \& AWGN} of \textbf{6 PSK/QAM modulations} using \textbf{MATLAB} and \textbf{ADALM Pluto SDRs}.}}
\vspace{-1.1em}
\resumeItem{Awarded \href{https://drive.google.com/file/d/13trX0cGdl5vBZcNbCW-TrnLLcUthr7jY/view?usp=sharing}{\color{UI_blue}\textbf{2nd Prize at STMicroelectronics National Innovation Fair 2024}} and \href{https://www.linkedin.com/posts/devdesai444_vlsidesign-embeddeddesign-innovation-activity-7153688638977982464-ISFt?utm_source=share\&utm_medium=member_android}{\color{UI_blue}\textbf{Best Research at VLSI Design Conference 2024}}.}
\resumeItemListEnd


\vspace{-0.1em}
\resumeProjectHeading
{\href{https://drishti-svnit.github.io/rover/agastya/electronics.html}{\color{UI_blue}\textbf{Agastya: Autonomous Mars-Analog Rover}} $|$ \emph{Python, C++, ROS Noetic, OpenCV, Keras, TensorFlow Lite}}{}
\resumeItemListStart
\resumeItem{Contributed a \textbf{ROS Noetic sensor-fusion stack} fusing \textbf{2D LiDAR}, \textbf{GPS}, \textbf{IMU}, and \textbf{magnetometer} through an \textbf{Extended Kalman Filter} for real-time \textbf{2D pose tracking} at \textbf{1.5m waypoint precision} winning \textbf{GUJCOST Robofest 3.0}.}
\resumeItem{Built the onboard perception with \textbf{OpenCV camera calibration} at \textbf{0.32 px reprojection error} feeding a \textbf{Keras TFLite CNN} on \textbf{2,000 labeled frames} hitting \textbf{94\% accuracy} at real-time \textbf{8 FPS on Jetson Nano} embedded platform.}
\resumeItem{Implemented \textbf{forward and inverse kinematics} in low-level \textbf{C++} for the \textbf{6-DOF manipulator} through \textbf{Pieper analytic decomposition} at \textbf{40 microsecond latency} cutting teleoperation from \textbf{90s to 25s} for equipment servicing.}
\resumeItemListEnd

\resumeSubHeadingListEnd
%-----------PUBLICATIONS-----------
\vspace{-1.3em}
\section{\textbf{Publications}}
\vspace{-0.2em}
\begin{itemize}[leftmargin=0.15in, label={}]
\small{
% \item{\href{https://doi.org/10.36227/techrxiv.176801002.20103410/v1}{\textbf{CVE Semantic: Learning Logic Vulnerability Patterns through Semantic Analysis of CVE Fix Differentials} - Published in \textbf{\color{UI_blue}TechRxiv}}}\\
% \vspace{-15pt}
\item{\href{https://drive.google.com/file/d/1d-JPLJv-wpL5umWtiw5NFIt48b5kgSGo/view?usp=sharing}{\textbf{Radio Modulation Classification based on Federated Learning} - Published at \textbf{\color{UI_blue}STMicroelectronics TechWeek'25}}}\\
\vspace{-15pt}
\item{\href{https://www.ursi.org/proceedings/RCRS/2024/RCRS2024_0227.pdf}{\textbf{Lunar Differential Positioning Architecture using Extended Kalman Filter} - Published at \textbf{\color{UI_blue}URSI-RCRS'24}, in \textbf{\color{UI_blue}Collaboration with ISRO}}}\\
\vspace{-15pt}
\item{\href{https://doi.org/10.1109/ICECCME62383.2024.10797138}{\textbf{An Effective Wireless Communication Architecture using Ultra-Lightweight} Automatic Modulation Classification (A.M.C.) Model over Cortex M4-based Edge Device - Published at \textbf{\color{UI_blue}ICECCME'24} (\textbf{\color{UI_blue}IEEE}) and Best Research award at \textbf{\color{UI_blue}37th International VLSI Design Conference}}}
}
\end{itemize}
%-----------EDUCATION-----------
\vspace{-1.6em}
\section{\textbf{Education}}
\resumeSubHeadingListStart
\resumeSubheading
{University at Buffalo, State University of New York}{\textbf{Aug. 2025 - Dec. 2026 (Expected)}}
{\footnotesize Masters in Computer Science (Rel. Courses: GPU Programming, Compilers, Computer Architecture, Deep Learning)}{New York, USA}
\resumeSubheading
{National Institute of Technology, Surat}{\textbf{Oct. 2021 - May 2025}}
{\footnotesize B.Tech in Electronics \& Communication Engineering (Rel. Courses: Digital Signal Processing, VLSI Design, Embedded Systems)}{Gujarat, India}
\resumeSubHeadingListEnd
%-----------PROGRAMMING SKILLS-----------
\vspace{-1em}
\section{\textbf{Technical Skills}}
\vspace{-0.3em}
\begin{itemize}[leftmargin=0.15in, label={}]
\small{\item{
\textbf{Languages}{: Python, C, C++, Go, CUDA, Triton, TypeScript, SQL, MATLAB, SystemVerilog}
\vspace{-0.6em}
\item{\textbf{ML \& DSP}{: PyTorch, JAX, TensorFlow, scikit-learn, ONNX Runtime, TensorRT, vLLM, Nsight, LangChain, LangGraph, LlamaIndex, Pinecone, Qdrant, FastMCP, Ray, OpenMP, Claude Code, Cursor, GitHub Copilot}}
\vspace{-0.6em}
\item{\textbf{Cloud \& Infra}{: Linux, Docker, Kubernetes, gRPC, Node.js, FastAPI, Airflow, AWS (S3, EC2, Lambda, SageMaker), GCP, PostgreSQL, Redis}}}}
\end{itemize}
\end{document}
`;

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: projects } = await supabase
      .from('projects')
      .select('uuid, title, description, status, main_document, owner_id, group_id, created_at, updated_at, last_edited_at')
      .eq('owner_id', user.id)
      .order('last_edited_at', { ascending: false });

    const result = await Promise.all(
      (projects || []).map(async (p) => {
        const { data: files } = await supabase
          .from('project_files')
          .select('uuid')
          .eq('project_uuid', p.uuid);

        return {
          uuid: p.uuid,
          title: p.title,
          description: p.description,
          status: p.status,
          mainDocument: p.main_document,
          ownerId: p.owner_id,
          groupId: p.group_id,
          fileUuids: (files || []).map((f) => f.uuid),
          createdAt: p.created_at,
          updatedAt: p.updated_at,
          lastEditedAt: p.last_edited_at,
        };
      })
    );

    return NextResponse.json({ projects: result });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const projectUuid = body.project_uuid || uuidv4();
    const title = body.title || 'Untitled';

    // Each resume is a folder in Storage: {folder}/{folder}.tex + {folder}/{folder}JD.txt
    const folder = await uniqueFolder(sanitizeFolder(title));
    const fileName = `${folder}.tex`;
    const content = DEFAULT_LATEX;

    // Storage is the source of truth for content; write the folder + both files now.
    await uploadTex(folder, content);
    await uploadJD(folder, '');

    await supabase.from('projects').insert({
      uuid: projectUuid,
      title,
      owner_id: user.id,
      main_document: fileName,
      storage_folder: folder,
    });

    // Pointer row keeps the editor's file model working; content mirrored as backup.
    const fileUuid = uuidv4();
    await supabase.from('project_files').insert({
      uuid: fileUuid,
      project_uuid: projectUuid,
      name: fileName,
      path: fileName,
      content,
      mime_type: 'text/x-latex',
      size: Buffer.byteLength(content),
    });

    const { data: project } = await supabase
      .from('projects')
      .select('*')
      .eq('uuid', projectUuid)
      .single();

    return NextResponse.json({
      project: {
        uuid: project!.uuid,
        title: project!.title,
        description: project!.description,
        status: project!.status,
        mainDocument: project!.main_document,
        ownerId: project!.owner_id,
        groupId: project!.group_id,
        fileUuids: [fileUuid],
        createdAt: project!.created_at,
        updatedAt: project!.updated_at,
        lastEditedAt: project!.last_edited_at,
      },
    }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
