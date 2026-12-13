const filename = `quickscan-${codeTypeSelect.value}.png`;
    const file = new File([blob], filename, { type: "image/png" });

    if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
      try {
        await navigator.share({
          title: "QuickScan Code",
          text: getEncodedPayload(),
          files: [file],
        });
      } catch (err) {
        if (err.name !== "AbortError") {
          showToast("Unable to share image");
        }
      }
    } else {
      showToast("Share not supported here — use Download PNG");
    }
  }

  // --- Shared Utilities ---
  async function copyToClipboard(text, successMessage) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMessage);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      showToast(successMessage);
    }
  }

  let toastTimeout;
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 2200);
  }
});

         

       
    