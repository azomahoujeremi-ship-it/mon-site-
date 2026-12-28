'use strict';

const STORAGE_KEY = 'comptoir-orders-v1';
const NEXT_ORDER_NUMBER_KEY = 'comptoir-next-order-number-v1';
const form = document.querySelector('#order-form');
const list = document.querySelector('#order-list');
const filter = document.querySelector('#order-filter');
const dateFilter = document.querySelector('#order-date-filter');
const feedback = document.querySelector('#form-feedback');
const timeInput = document.querySelector('#order-time');
const todayLabel = document.querySelector('#today-label');
const photoInput = document.querySelector('#order-photos');
const photoPreviews = document.querySelector('#photo-previews');
const submitButton = form.querySelector('button[type="submit"]');
const MAX_PHOTOS = 3;
const MAX_PHOTO_SIZE = 8 * 1024 * 1024;
const MAX_PHOTO_DIMENSION = 1200;

const localDateTimeValue = (date) => {
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

const dateFormatter = new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
});
const amountFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const today = new Date();
todayLabel.textContent = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
}).format(today);
timeInput.value = localDateTimeValue(today);

let orders = [];
const selectedOrderIds = new Set();
let storageAvailable = true;
let savedNextOrderNumber = 1;

try {
    const savedOrders = localStorage.getItem(STORAGE_KEY);
    if (savedOrders) {
        const parsedOrders = JSON.parse(savedOrders);
        if (!Array.isArray(parsedOrders)) {
            throw new TypeError('Les données enregistrées ne sont pas une liste de commandes.');
        }
        orders = parsedOrders;
    }
    const storedNextOrderNumber = Number(localStorage.getItem(NEXT_ORDER_NUMBER_KEY));
    if (Number.isSafeInteger(storedNextOrderNumber) && storedNextOrderNumber > 0) {
        savedNextOrderNumber = storedNextOrderNumber;
    }
} catch (error) {
    storageAvailable = false;
    feedback.textContent = 'Impossible de lire les commandes enregistrées. Vérifiez les données du navigateur avant de continuer.';
    console.error('Erreur de lecture des commandes locales :', error);
}

let nextOrderNumber = Math.max(orders.reduce((highest, order) =>
    Number.isSafeInteger(order.orderNumber) && order.orderNumber > highest
        ? order.orderNumber
        : highest, 0) + 1, savedNextOrderNumber);
let orderNumbersMigrated = false;
orders.forEach((order) => {
    if (!Number.isSafeInteger(order.orderNumber) || order.orderNumber < 1) {
        order.orderNumber = nextOrderNumber++;
        orderNumbersMigrated = true;
    }
});
if (orderNumbersMigrated) saveOrders();

function saveOrders() {
    if (!storageAvailable) {
        feedback.textContent = 'Les commandes ne sont pas enregistrées : le stockage local est indisponible.';
        return false;
    }
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
        localStorage.setItem(NEXT_ORDER_NUMBER_KEY, String(nextOrderNumber));
        return true;
    } catch (error) {
        storageAvailable = false;
        feedback.textContent = 'La commande est affichée, mais n’a pas pu être enregistrée sur cet appareil.';
        console.error('Erreur d’enregistrement des commandes locales :', error);
        return false;
    }
}

function createTextElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    element.textContent = text;
    return element;
}

function photoValidationMessage(files) {
    if (files.length > MAX_PHOTOS) return `Choisis au maximum ${MAX_PHOTOS} photos.`;
    if (files.some((file) => !file.type.startsWith('image/'))) return 'Choisis uniquement des fichiers image.';
    if (files.some((file) => file.size > MAX_PHOTO_SIZE)) return 'Chaque photo doit faire 8 Mo maximum.';
    return '';
}

function clearPhotoPreviews() {
    photoPreviews.replaceChildren();
    const previewUrls = photoPreviews.dataset.previewUrls;
    if (previewUrls) previewUrls.split('|').forEach((url) => URL.revokeObjectURL(url));
    delete photoPreviews.dataset.previewUrls;
}

function renderPhotoPreviews(files) {
    clearPhotoPreviews();
    const urls = [];
    files.forEach((file) => {
        const figure = document.createElement('figure');
        figure.className = 'photo-preview';
        const image = document.createElement('img');
        const url = URL.createObjectURL(file);
        urls.push(url);
        image.src = url;
        image.alt = `Aperçu de ${file.name}`;
        figure.append(image, createTextElement('figcaption', '', file.name));
        photoPreviews.append(figure);
    });
    if (urls.length) photoPreviews.dataset.previewUrls = urls.join('|');
}

function readBlobAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('La photo n’a pas pu être lue.'));
        };
        reader.onerror = () => reject(reader.error || new Error('La photo n’a pas pu être lue.'));
        reader.readAsDataURL(blob);
    });
}

async function compressPhoto(file) {
    const bitmap = await createImageBitmap(file);
    try {
        const scale = Math.min(1, MAX_PHOTO_DIMENSION / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Impossible de préparer la photo.');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

        const compressedImage = await new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (blob) resolve(blob);
                else reject(new Error('La photo n’a pas pu être compressée.'));
            }, 'image/jpeg', 0.76);
        });
        return await readBlobAsDataUrl(compressedImage);
    } finally {
        bitmap.close();
    }
}

function buildWhatsAppMessage(order) {
    const lines = [
        `Bonjour, voici le récapitulatif de la commande ${order.orderNumber} :`,
        `Client : ${order.customer}`,
        `Commande : ${order.details}`,
        ...(order.flavors ? [`Saveurs : ${order.flavors}`] : []),
        `Date et heure : ${dateFormatter.format(new Date(order.orderTime))} à ${new Intl.DateTimeFormat('fr-FR', {
            hour: '2-digit',
            minute: '2-digit'
        }).format(new Date(order.orderTime))}`,
        `Montant : ${amountFormatter.format(order.amount)}`,
        `Remise : ${order.delivery === 'delivery' ? 'Livraison' : 'À récupérer'}`
    ];
    return lines.join('\n');
}

function createOrderCard(order) {
    const card = document.createElement('article');
    card.className = 'order-card';
    card.dataset.orderId = order.id;

    const main = document.createElement('div');
    main.className = 'order-main';
    const topline = document.createElement('div');
    topline.className = 'order-topline';
    const titleBlock = document.createElement('div');
    titleBlock.className = 'order-title-block';
    titleBlock.append(
        createTextElement('span', 'order-name', `Commande ${order.orderNumber}`),
        createTextElement('span', 'order-customer', order.customer)
    );
    const orderTime = createTextElement('time', 'order-time', new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
    }).format(new Date(order.orderTime)));
    topline.append(titleBlock, orderTime);
    const details = createTextElement('p', 'order-details', order.details);
    const bottom = document.createElement('div');
    bottom.className = 'order-bottom';
    const deliveryTag = createTextElement(
        'span',
        `delivery-tag${order.delivery === 'pickup' ? ' pickup' : ''}`,
        order.delivery === 'delivery' ? 'À livrer' : 'À récupérer'
    );
    const amount = createTextElement('span', 'order-amount', amountFormatter.format(order.amount));
    bottom.append(deliveryTag, amount);
    main.append(topline, details);
    if (order.flavors) {
        main.append(createTextElement('p', 'order-flavors', `Saveurs : ${order.flavors}`));
    }
    if (Array.isArray(order.photos) && order.photos.length > 0) {
        const photos = document.createElement('div');
        photos.className = 'order-photos';
        order.photos.forEach((source, index) => {
            const image = document.createElement('img');
            image.className = 'order-photo';
            image.src = source;
            image.alt = `Photo exemple ${index + 1} de la commande ${order.orderNumber}`;
            photos.append(image);
        });
        main.append(photos);
    }
    main.append(bottom);

    const actions = document.createElement('div');
    actions.className = 'order-actions';
    const selectLabel = document.createElement('label');
    selectLabel.className = 'order-select';
    const selectCheckbox = document.createElement('input');
    selectCheckbox.type = 'checkbox';
    selectCheckbox.dataset.orderSelection = 'true';
    selectCheckbox.dataset.orderId = order.id;
    selectCheckbox.checked = selectedOrderIds.has(order.id);
    selectCheckbox.setAttribute('aria-label', `Sélectionner la commande ${order.orderNumber}`);
    selectLabel.append(selectCheckbox, createTextElement('span', '', 'Sélectionner'));
    const pdfButton = createTextElement('button', 'pdf-button', 'PDF');
    pdfButton.type = 'button';
    pdfButton.dataset.action = 'pdf';
    pdfButton.dataset.orderId = order.id;
    pdfButton.setAttribute('aria-label', `Exporter la commande ${order.orderNumber} de ${order.customer} en PDF`);
    const sharePdfButton = createTextElement('button', 'pdf-button whatsapp-pdf-button', 'WhatsApp PDF');
    sharePdfButton.type = 'button';
    sharePdfButton.dataset.action = 'share-pdf';
    sharePdfButton.dataset.orderId = order.id;
    sharePdfButton.setAttribute('aria-label', `Envoyer le PDF de la commande ${order.orderNumber} de ${order.customer} sur WhatsApp`);
    const shareLink = createTextElement('a', 'share-button', 'WhatsApp ↗');
    shareLink.href = `https://wa.me/${order.phone ? order.phone.replace(/\D/g, '') : ''}?text=${encodeURIComponent(buildWhatsAppMessage(order))}`;
    shareLink.target = '_blank';
    shareLink.rel = 'noopener noreferrer';
    shareLink.setAttribute('aria-label', `Partager la commande ${order.orderNumber} de ${order.customer} sur WhatsApp`);
    const deleteButton = createTextElement('button', 'delete-button', 'Supprimer');
    deleteButton.type = 'button';
    deleteButton.dataset.action = 'delete';
    deleteButton.dataset.orderId = order.id;
    deleteButton.setAttribute('aria-label', `Supprimer la commande ${order.orderNumber} de ${order.customer}`);
    actions.append(selectLabel, pdfButton, sharePdfButton, shareLink, deleteButton);
    card.append(main, actions);
    return card;
}

function createOrdersPdf(selectedOrders) {
    const { jsPDF } = window.jspdf || {};
    if (!jsPDF) throw new Error('La bibliothèque de création PDF est indisponible.');

    const document = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageWidth = document.internal.pageSize.getWidth();
    const pageHeight = document.internal.pageSize.getHeight();
    const margin = 16;
    const contentWidth = pageWidth - margin * 2;
    const formattedNow = new Intl.DateTimeFormat('fr-FR', {
        dateStyle: 'long',
        timeStyle: 'short'
    }).format(new Date());

    selectedOrders.forEach((order, orderIndex) => {
        if (orderIndex > 0) document.addPage();
        document.setFillColor(46, 104, 77);
        document.rect(0, 0, pageWidth, 34, 'F');
        document.setTextColor(255, 255, 255);
        document.setFont('helvetica', 'bold');
        document.setFontSize(18);
        document.text(`Commande ${order.orderNumber}`, margin, 16);
        document.setFont('helvetica', 'normal');
        document.setFontSize(10);
        document.text(order.customer, margin, 24);
        document.text(`Créé le ${formattedNow}`, margin, 30);

        let y = 46;
        const addField = (label, value) => {
            document.setTextColor(33, 79, 57);
            document.setFont('helvetica', 'bold');
            document.setFontSize(10);
            document.text(label, margin, y);
            y += 5;
            document.setTextColor(40, 53, 44);
            document.setFont('helvetica', 'normal');
            document.setFontSize(11);
            const lines = document.splitTextToSize(String(value), contentWidth);
            const lineHeight = 5;
            if (y + lines.length * lineHeight > pageHeight - margin) {
                document.addPage();
                y = margin;
            }
            document.text(lines, margin, y);
            y += lines.length * lineHeight + 5;
        };
        const orderDate = new Date(order.orderTime);
        addField('Date et heure', `${dateFormatter.format(orderDate)} à ${new Intl.DateTimeFormat('fr-FR', {
            hour: '2-digit',
            minute: '2-digit'
        }).format(orderDate)}`);
        addField('Commande', order.details);
        if (order.flavors) addField('Saveurs', order.flavors);
        addField('Mode de remise', order.delivery === 'delivery' ? 'À livrer' : 'À récupérer');
        addField('Montant', `${amountFormatter.format(order.amount)} FCFA`);

        if (Array.isArray(order.photos) && order.photos.length) {
            const imageGap = 5;
            const imageWidth = (contentWidth - imageGap * (Math.min(order.photos.length, MAX_PHOTOS) - 1)) /
                Math.min(order.photos.length, MAX_PHOTOS);
            order.photos.slice(0, MAX_PHOTOS).forEach((photo, photoIndex) => {
                const imageInfo = document.getImageProperties(photo);
                const scale = Math.min(imageWidth / imageInfo.width, 40 / imageInfo.height);
                const width = imageInfo.width * scale;
                const height = imageInfo.height * scale;
                if (y + height > pageHeight - margin) {
                    document.addPage();
                    y = margin;
                }
                document.addImage(
                    photo,
                    imageInfo.type,
                    margin + photoIndex * (imageWidth + imageGap),
                    y,
                    width,
                    height
                );
            });
        }
    });

    return document.output('blob');
}

function shareOrdersPdf(orderIds) {
    const selectedOrders = orders.filter((order) => orderIds.includes(order.id));
    if (!selectedOrders.length || selectedOrders.length !== orderIds.length) return;

    try {
        const blob = createOrdersPdf(selectedOrders);
        const isSingleOrder = selectedOrders.length === 1;
        const filename = isSingleOrder
            ? `commande-${selectedOrders[0].orderNumber}.pdf`
            : `commandes-selection-${new Date().toISOString().slice(0, 10)}.pdf`;
        const file = new File([blob], filename, { type: 'application/pdf' });
        const message = isSingleOrder
            ? buildWhatsAppMessage(selectedOrders[0])
            : `Voici le PDF de ${selectedOrders.length} commandes.`;

        if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
            navigator.share({ files: [file], title: 'Commandes - Traiteur facile sénégale', text: message })
                .then(() => {
                    feedback.textContent = 'Le PDF a été partagé.';
                })
                .catch((error) => {
                    if (error.name !== 'AbortError') {
                        feedback.textContent = 'Le partage du PDF a échoué. Réessaie ou télécharge le PDF.';
                        console.error('Erreur de partage du PDF :', error);
                    }
                });
            return;
        }

        const url = URL.createObjectURL(blob);
        const download = document.createElement('a');
        download.href = url;
        download.download = filename;
        document.body.append(download);
        download.click();
        download.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);

        const phone = isSingleOrder && selectedOrders[0].phone
            ? selectedOrders[0].phone.replace(/\D/g, '')
            : '';
        const whatsappUrl = `https://wa.me/${phone}?text=${encodeURIComponent(
            `${message}\n\nLe PDF vient d’être téléchargé. Ajoute-le à la conversation WhatsApp en pièce jointe.`
        )}`;
        window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
        feedback.textContent = 'PDF téléchargé. Ajoute-le en pièce jointe dans WhatsApp.';
    } catch (error) {
        feedback.textContent = 'Impossible de créer ou partager le PDF. Réessaie.';
        console.error('Erreur de création ou de partage du PDF :', error);
    }
}

function printOrders(orderSelection = null) {
    let selectedOrders = null;
    if (Array.isArray(orderSelection)) {
        selectedOrders = orders.filter((order) => orderSelection.includes(order.id));
        if (selectedOrders.length !== orderSelection.length) return;
    } else if (orderSelection) {
        const selectedOrder = orders.find((order) => order.id === orderSelection);
        if (!selectedOrder) return;
        selectedOrders = [selectedOrder];
    }

    if (selectedOrders && selectedOrders.length === 0) {
        feedback.textContent = 'Sélectionnez au moins une commande pour créer le PDF.';
        return;
    }
    if (!selectedOrders && orders.length === 0) {
        feedback.textContent = 'Ajoutez au moins une commande avant de créer le PDF.';
        return;
    }

    const previousFilter = filter.value;
    const previousDateFilter = dateFilter.value;
    const previousTitle = document.title;
    filter.value = 'all';
    dateFilter.value = '';
    renderOrders();

    const title = document.querySelector('#print-document-title');
    const subtitle = document.querySelector('#print-document-subtitle');
    const now = new Date();
    const formattedNow = new Intl.DateTimeFormat('fr-FR', {
        dateStyle: 'long',
        timeStyle: 'short'
    }).format(now);
    const singleOrder = selectedOrders && selectedOrders.length === 1 ? selectedOrders[0] : null;
    if (singleOrder) {
        title.textContent = `Commande ${singleOrder.orderNumber} · ${singleOrder.customer}`;
        subtitle.textContent = `Commande du ${dateFormatter.format(new Date(singleOrder.orderTime))} · Créé le ${formattedNow}`;
    } else if (selectedOrders) {
        const uniqueDates = new Set(selectedOrders.map((order) =>
            localDateTimeValue(new Date(order.orderTime)).slice(0, 10)));
        const dateLabel = uniqueDates.size === 1
            ? `Commandes du ${dateFormatter.format(new Date(selectedOrders[0].orderTime))}`
            : 'Commandes de plusieurs dates';
        title.textContent = `${selectedOrders.length} commandes sélectionnées`;
        subtitle.textContent = `${dateLabel} · Créé le ${formattedNow}`;
    } else {
        title.textContent = 'Récapitulatif des commandes';
        subtitle.textContent = `Créé le ${formattedNow} · ${orders.length} commande${orders.length === 1 ? '' : 's'}`;
    }

    if (selectedOrders) {
        const selectedIds = new Set(selectedOrders.map((order) => order.id));
        list.querySelectorAll('.order-card').forEach((card) => {
            if (selectedIds.has(card.dataset.orderId)) card.classList.add('print-selected');
        });
        document.body.classList.add('print-selection');
    }
    document.body.classList.add('printing');
    document.title = singleOrder
        ? `Commande ${singleOrder.orderNumber} - ${singleOrder.customer}`
        : selectedOrders
            ? `${selectedOrders.length} commandes - PDF`
            : 'Commandes - PDF';

    try {
        window.print();
    } finally {
        document.body.classList.remove('printing', 'print-selection');
        document.querySelectorAll('.print-selected').forEach((card) => card.classList.remove('print-selected'));
        document.title = previousTitle;
        filter.value = previousFilter;
        dateFilter.value = previousDateFilter;
        renderOrders();
    }
}

function getVisibleOrders() {
    return orders
        .filter((order) =>
            (filter.value === 'all' || order.delivery === filter.value) &&
            (!dateFilter.value ||
                localDateTimeValue(new Date(order.orderTime)).slice(0, 10) === dateFilter.value))
        .sort((a, b) => new Date(b.orderTime) - new Date(a.orderTime));
}

function updateSelectionControls(visibleOrders) {
    const selectedVisibleCount = visibleOrders.filter((order) => selectedOrderIds.has(order.id)).length;
    const selectAll = document.querySelector('#select-visible-orders');
    const exportSelected = document.querySelector('#export-selected-pdf');
    const shareSelected = document.querySelector('#share-selected-pdf');
    selectAll.disabled = visibleOrders.length === 0;
    selectAll.checked = visibleOrders.length > 0 && selectedVisibleCount === visibleOrders.length;
    selectAll.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < visibleOrders.length;
    document.querySelector('#selection-count').textContent =
        `${selectedOrderIds.size} commande${selectedOrderIds.size === 1 ? '' : 's'} sélectionnée${selectedOrderIds.size === 1 ? '' : 's'}`;
    exportSelected.textContent = `PDF sélection (${selectedOrderIds.size})`;
    exportSelected.disabled = selectedOrderIds.size === 0;
    shareSelected.disabled = selectedOrderIds.size === 0;
}

function renderOrders() {
    list.replaceChildren();
    const visibleOrders = getVisibleOrders();

    document.querySelector('#orders-count').textContent =
        `${visibleOrders.length} commande${visibleOrders.length === 1 ? '' : 's'}`;

    if (visibleOrders.length === 0) {
        const hasActiveFilter = filter.value !== 'all' || Boolean(dateFilter.value);
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.append(
            createTextElement('span', 'empty-icon', '＋'),
            createTextElement('strong', '', hasActiveFilter ? 'Aucune commande correspondante' : 'Tout est prêt pour commencer'),
            createTextElement('p', '', filter.value === 'all'
                ? (dateFilter.value ? 'Choisissez une autre date ou ajoutez une commande.' : 'Ajoutez votre première commande avec le formulaire.')
                : 'Essayez un autre filtre ou ajoutez une commande.')
        );
        list.append(empty);
    } else {
        visibleOrders.forEach((order) => list.append(createOrderCard(order)));
    }

    const todayKey = new Date().toDateString();
    const todayOrders = orders.filter((order) => new Date(order.orderTime).toDateString() === todayKey);
    document.querySelector('#today-count').textContent = String(todayOrders.length);
    document.querySelector('#today-total').textContent = amountFormatter.format(
        todayOrders.reduce((total, order) => total + Number(order.amount), 0)
    );
    document.querySelector('#delivery-count').textContent = String(
        todayOrders.filter((order) => order.delivery === 'delivery').length
    );
    updateSelectionControls(visibleOrders);
}

photoInput.addEventListener('change', () => {
    const files = Array.from(photoInput.files);
    const errorMessage = photoValidationMessage(files);
    feedback.textContent = errorMessage;
    if (errorMessage) {
        photoInput.value = '';
        clearPhotoPreviews();
        return;
    }
    renderPhotoPreviews(files);
});

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    feedback.textContent = '';
    const formData = new FormData(form);
    const amount = Number(formData.get('amount'));
    const orderTime = String(formData.get('orderTime'));
    const photoFiles = Array.from(photoInput.files);
    if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(new Date(orderTime).getTime())) {
        feedback.textContent = 'Vérifiez le montant et la date/heure de la commande.';
        return;
    }
    const photoError = photoValidationMessage(photoFiles);
    if (photoError) {
        feedback.textContent = photoError;
        return;
    }

    const order = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        orderNumber: nextOrderNumber,
        customer: String(formData.get('customer')).trim(),
        details: String(formData.get('details')).trim(),
        flavors: String(formData.get('flavors') || '').trim(),
        photos: [],
        orderTime: new Date(orderTime).toISOString(),
        amount,
        delivery: String(formData.get('delivery')),
        phone: String(formData.get('phone')).trim()
    };

    if (!order.customer || !order.details) {
        feedback.textContent = 'Indiquez le nom du client et le détail de la commande.';
        return;
    }

    submitButton.disabled = true;
    if (photoFiles.length) feedback.textContent = 'Préparation des photos…';
    try {
        order.photos = await Promise.all(photoFiles.map(compressPhoto));
    } catch (error) {
        feedback.textContent = 'Une photo n’a pas pu être préparée. Essaie un autre fichier image.';
        console.error('Erreur de préparation des photos de commande :', error);
        submitButton.disabled = false;
        return;
    }
    submitButton.disabled = false;

    orders.push(order);
    nextOrderNumber += 1;
    const saved = saveOrders();
    if (saved) feedback.textContent = 'Commande enregistrée.';
    form.reset();
    clearPhotoPreviews();
    timeInput.value = localDateTimeValue(new Date());
    document.querySelector('input[name="delivery"][value="delivery"]').checked = true;
    renderOrders();
});

function resetSelectionAndRender() {
    selectedOrderIds.clear();
    renderOrders();
}

filter.addEventListener('change', resetSelectionAndRender);
dateFilter.addEventListener('change', resetSelectionAndRender);

document.querySelector('#select-visible-orders').addEventListener('change', (event) => {
    getVisibleOrders().forEach((order) => {
        if (event.target.checked) selectedOrderIds.add(order.id);
        else selectedOrderIds.delete(order.id);
    });
    renderOrders();
});

document.querySelector('#export-selected-pdf').addEventListener('click', () =>
    printOrders(Array.from(selectedOrderIds)));

document.querySelector('#share-selected-pdf').addEventListener('click', () =>
    shareOrdersPdf(Array.from(selectedOrderIds)));

document.querySelector('#export-all-pdf').addEventListener('click', () => printOrders());

list.addEventListener('change', (event) => {
    const checkbox = event.target.closest('input[data-order-selection]');
    if (!checkbox) return;
    if (checkbox.checked) selectedOrderIds.add(checkbox.dataset.orderId);
    else selectedOrderIds.delete(checkbox.dataset.orderId);
    updateSelectionControls(getVisibleOrders());
});

list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'pdf') {
        printOrders(button.dataset.orderId);
        return;
    }
    if (button.dataset.action === 'share-pdf') {
        shareOrdersPdf([button.dataset.orderId]);
        return;
    }
    if (button.dataset.action !== 'delete') return;
    const order = orders.find((entry) => entry.id === button.dataset.orderId);
    if (!order || !window.confirm(`Supprimer la commande ${order.orderNumber} de ${order.customer} ?`)) return;
    orders = orders.filter((entry) => entry.id !== order.id);
    selectedOrderIds.delete(order.id);
    saveOrders();
    renderOrders();
});

const carousel = document.querySelector('#cafe-carousel');
if (carousel) {
    const slides = Array.from(carousel.querySelectorAll('.cafe-photo'));
    const dots = Array.from(carousel.querySelectorAll('.carousel-dot'));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let activeSlide = 0;
    let timerId = 0;
    let pointerInside = false;
    let hasFocus = false;

    function showSlide(index) {
        activeSlide = (index + slides.length) % slides.length;
        slides.forEach((slide, slideIndex) => {
            const isActive = slideIndex === activeSlide;
            slide.classList.toggle('is-active', isActive);
            slide.setAttribute('aria-hidden', String(!isActive));
            dots[slideIndex].classList.toggle('is-active', isActive);
            dots[slideIndex].setAttribute('aria-pressed', String(isActive));
        });
    }

    function stopCarousel() {
        window.clearInterval(timerId);
        timerId = 0;
    }

    function startCarousel() {
        stopCarousel();
        if (reducedMotion.matches || pointerInside || hasFocus || document.hidden) return;
        timerId = window.setInterval(() => showSlide(activeSlide + 1), 5500);
    }

    carousel.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-carousel-direction], button[data-carousel-slide]');
        if (!button) return;
        if (button.hasAttribute('data-carousel-slide')) {
            showSlide(Number(button.dataset.carouselSlide));
        } else {
            showSlide(activeSlide + (button.dataset.carouselDirection === 'next' ? 1 : -1));
        }
        startCarousel();
    });

    carousel.addEventListener('pointerenter', () => {
        pointerInside = true;
        stopCarousel();
    });
    carousel.addEventListener('pointerleave', () => {
        pointerInside = false;
        startCarousel();
    });
    carousel.addEventListener('focusin', () => {
        hasFocus = true;
        stopCarousel();
    });
    carousel.addEventListener('focusout', (event) => {
        if (!carousel.contains(event.relatedTarget)) {
            hasFocus = false;
            startCarousel();
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stopCarousel();
        else startCarousel();
    });
    reducedMotion.addEventListener('change', startCarousel);
    startCarousel();
}

renderOrders();
