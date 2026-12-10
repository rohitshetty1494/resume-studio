\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{mycv}[2024/01/01 fixture class]
\LoadClass[10pt]{article}
\RequirePackage[margin=1.5cm]{geometry}
\RequirePackage{fontspec}
\setmainfont{TeX Gyre Heros}
\RequirePackage{xcolor}
\definecolor{awesome}{HTML}{DC3522}
\newcommand{\name}[2]{\def\@firstname{#1}\def\@lastname{#2}}
\newcommand{\makecvheader}{{\Huge\@firstname\ \textbf{\@lastname}}\par\bigskip}
\newcommand{\cvsection}[1]{\par\bigskip{\Large\color{awesome}\textbf{#1}}\par\smallskip}
\newcommand{\cventry}[5]{\textbf{#2} \hfill {\color{awesome}#3}\par #1 \hfill #4\par #5\par\medskip}
\newenvironment{cvitems}{\begin{itemize}}{\end{itemize}}
\pagestyle{empty}
